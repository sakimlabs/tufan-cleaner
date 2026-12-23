import type { AiProtocol, CustomProfile } from '../../../shared/types';
import { getCustomProfiles } from '../settings';
import { getCustomProfileKey } from '../settings';

/**
 * Normalize a Base URL: trim, ensure it's absolute, strip trailing slashes.
 * Never blindly append /v1 if the URL already contains a path segment.
 */
export function normalizeBaseUrl(raw: string, protocol: AiProtocol): string {
  let url = raw.trim();
  if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
  url = url.replace(/\/+$/, '');

  if (protocol === 'openai') {
    if (!/\/v\d+$/i.test(url) && !/\/(v1|models|chat)/i.test(url)) {
      const u = new URL(url);
      if (u.pathname === '/' || u.pathname === '') {
        url += '/v1';
      }
    }
  }
  return url;
}

/**
 * Build the models endpoint for model discovery.
 * Returns null for protocols that don't support model discovery.
 */
export function modelsEndpoint(baseUrl: string, protocol: AiProtocol): string | null {
  const base = normalizeBaseUrl(baseUrl, protocol);
  if (protocol === 'openai') {
    return `${base}/models`;
  }
  return null;
}

/**
 * Validate a custom profile's fields, returning a list of human-readable errors.
 * Note: apiKey is no longer part of CustomProfile - it's stored separately and encrypted.
 */
export function validateCustomProfile(p: CustomProfile): string[] {
  const errors: string[] = [];
  if (!p.name.trim()) errors.push('Profile name is required.');
  if (p.name.trim().length > 64) errors.push('Profile name must be 64 characters or fewer.');
  if (p.protocol !== 'openai' && p.protocol !== 'anthropic') errors.push('Invalid protocol.');
  try {
    new URL(p.baseUrl.trim());
  } catch {
    errors.push('Base URL must be a valid URL.');
  }
  if (!p.model.trim()) errors.push('Model ID is required.');
  if (p.model.length > 200) errors.push('Model ID is too long.');
  if (p.headers) {
    for (const [k, v] of Object.entries(p.headers)) {
      if (!k.trim() || typeof v !== 'string') {
        errors.push('All custom header values must be non-empty strings.');
        break;
      }
    }
  }
  return errors;
}

/**
 * Discover available models from an OpenAI-compatible endpoint.
 * Returns an empty array if discovery is unsupported or fails.
 */
export async function discoverModels(profileId: string): Promise<{ models: string[]; error?: string }> {
  const config = await getCustomProfiles();
  const profile = config.profiles.find((p) => p.id === profileId);
  if (!profile) {
    return { models: [], error: 'Profile not found.' };
  }

  const apiKey = await getCustomProfileKey(profileId);
  const base = normalizeBaseUrl(profile.baseUrl, profile.protocol);
  const endpoint = `${base}/models`;

  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
  if (profile.headers) Object.assign(headers, profile.headers);

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);
    const res = await fetch(endpoint, { headers, signal: ctrl.signal });
    clearTimeout(timer);

    if (res.status === 404 || res.status === 405) {
      return { models: [], error: 'This endpoint does not support automatic model discovery. Enter a model ID manually.' };
    }
    if (res.status === 401 || res.status === 403) {
      return { models: [], error: `Authentication failed (HTTP ${res.status}). Check the API key.` };
    }
    if (!res.ok) {
      return { models: [], error: `Model discovery returned HTTP ${res.status}.` };
    }

    const data: unknown = await res.json();
    if (Array.isArray(data)) {
      const models = data.filter((m) => typeof m === 'object' && m && typeof (m as { id?: unknown }).id === 'string')
        .map((m) => (m as { id: string }).id);
      return { models };
    }
    if (data && typeof data === 'object' && Array.isArray((data as { data?: unknown[] }).data)) {
      const items = (data as { data: { id: string }[] }).data;
      return { models: items.filter((m) => typeof m?.id === 'string').map((m) => m.id) };
    }
    return { models: [], error: 'Unexpected response format from models endpoint.' };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Network error';
    if (msg === 'aborted') return { models: [], error: 'Model discovery timed out.' };
    return { models: [], error: `Could not reach the model endpoint: ${msg}` };
  }
}

/**
 * Result of a connection test.
 */
export type TestStatus =
  | 'success'
  | 'auth_failed'
  | 'model_not_found'
  | 'unsupported_endpoint'
  | 'network_unavailable'
  | 'timeout'
  | 'provider_error';

export interface TestResult {
  status: TestStatus;
  message: string;
  latencyMs?: number;
}

/**
 * Test the connection to a custom profile's endpoint.
 * Uses a minimal request that avoids unnecessary token consumption.
 */
export async function testConnection(profileId: string): Promise<TestResult> {
  const config = await getCustomProfiles();
  const profile = config.profiles.find((p) => p.id === profileId);
  if (!profile) {
    return { status: 'provider_error', message: 'Profile not found.' };
  }

  const apiKey = await getCustomProfileKey(profileId);
  const start = performance.now();
  const base = normalizeBaseUrl(profile.baseUrl, profile.protocol);

  if (profile.protocol === 'openai') {
    // OpenAI-compatible test: use /chat/completions with minimal payload
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;
    if (profile.headers) Object.assign(headers, profile.headers);

    const body = {
      model: profile.model,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
      stream: false,
    };

    const endpoint = `${base}/chat/completions`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);

    try {
      const res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
      clearTimeout(timer);
      const latency = Math.round(performance.now() - start);

      if (res.status === 401 || res.status === 403) {
        return { status: 'auth_failed', message: `Authentication failed (HTTP ${res.status}). Check the API key.`, latencyMs: latency };
      }
      if (res.status === 404) {
        return { status: 'model_not_found', message: 'Model not found or endpoint not available.', latencyMs: latency };
      }
      if (res.status === 400) {
        const text = await res.text().catch(() => '');
        return { status: 'provider_error', message: `Provider returned a validation error: ${text.slice(0, 200) || 'HTTP 400'}`, latencyMs: latency };
      }
      if (!res.ok) {
        return { status: 'provider_error', message: `Provider returned HTTP ${res.status}.`, latencyMs: latency };
      }

      const data: unknown = await res.json();
      const obj = data as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
      if (obj.error) return { status: 'provider_error', message: `Provider error: ${obj.error.message}`, latencyMs: latency };
      if (Array.isArray(obj.choices) && obj.choices.length > 0) {
        return { status: 'success', message: 'Connection successful. Endpoint is compatible.', latencyMs: latency };
      }
      return { status: 'unsupported_endpoint', message: 'Response format is not compatible with the OpenAI protocol.', latencyMs: latency };
    } catch (e) {
      clearTimeout(timer);
      const msg = e instanceof Error ? e.message : 'Unknown error';
      if (msg === 'aborted') return { status: 'timeout', message: 'Connection timed out after 15 seconds.' };
      return { status: 'network_unavailable', message: `Network error: ${msg}` };
    }
  } else {
    // Anthropic-compatible test: use /v1/messages with proper headers
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (apiKey) headers['x-api-key'] = apiKey;
    headers['anthropic-version'] = '2023-06-01';
    // Note: Do NOT use Authorization: Bearer for Anthropic
    if (profile.headers) Object.assign(headers, profile.headers);

    const body = {
      model: profile.model,
      max_tokens: 1,
      system: 'ping',
      messages: [{ role: 'user', content: 'ping' }],
    };

    // Build Anthropic endpoint - handle various base URL formats
    const anthropicBase = base.replace(/\/v\d+$/i, '');
    const endpoint = anthropicBase.endsWith('/v1/messages') ? anthropicBase : `${anthropicBase}/v1/messages`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);

    try {
      const res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
      clearTimeout(timer);
      const latency = Math.round(performance.now() - start);

      if (res.status === 401 || res.status === 403) {
        return { status: 'auth_failed', message: `Authentication failed (HTTP ${res.status}). Check the API key.`, latencyMs: latency };
      }
      if (res.status === 404) {
        return { status: 'model_not_found', message: 'Model not found or endpoint not available.', latencyMs: latency };
      }
      if (res.status === 400) {
        const text = await res.text().catch(() => '');
        return { status: 'provider_error', message: `Provider returned a validation error: ${text.slice(0, 200) || 'HTTP 400'}`, latencyMs: latency };
      }
      if (!res.ok) {
        return { status: 'provider_error', message: `Provider returned HTTP ${res.status}.`, latencyMs: latency };
      }

      const data: unknown = await res.json();
      const obj = data as { content?: { type?: string; text?: string }[]; error?: { type?: string; message?: string } };
      if (obj.error) return { status: 'provider_error', message: `Provider error: ${obj.error.message}`, latencyMs: latency };
      if (Array.isArray(obj.content) && obj.content.length > 0) {
        return { status: 'success', message: 'Connection successful. Endpoint is compatible.', latencyMs: latency };
      }
      return { status: 'unsupported_endpoint', message: 'Response format is not compatible with the Anthropic protocol.', latencyMs: latency };
    } catch (e) {
      clearTimeout(timer);
      const msg = e instanceof Error ? e.message : 'Unknown error';
      if (msg === 'aborted') return { status: 'timeout', message: 'Connection timed out after 15 seconds.' };
      return { status: 'network_unavailable', message: `Network error: ${msg}` };
    }
  }
}

/**
 * Send a chat completion request using the active custom profile.
 * Returns the raw parsed JSON from the provider (like the other providers do).
 * The caller (ai.ts) will then call parseAdvice on this raw result.
 */
export async function askCustom(req: { apiKey: string; system: string; user: string }): Promise<unknown> {
  const config = await getCustomProfiles();
  const profile = config.profiles.find((p) => p.id === config.activeProfileId) ?? config.profiles[0];
  if (!profile) {
    throw new Error('No custom AI profile is configured. Add one in Settings first.');
  }

  const apiKey = await getCustomProfileKey(profile.id);
  const base = normalizeBaseUrl(profile.baseUrl, profile.protocol);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (profile.headers) Object.assign(headers, profile.headers);

  const userMsg = req.user; // Already contains system prompt + question + data

  if (profile.protocol === 'openai') {
    const endpoint = `${base}/chat/completions`;
    const body = {
      model: profile.model,
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: userMsg },
      ],
      max_tokens: 16000,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      stream: false,
    };
    if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60_000);
    const res = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal });
    clearTimeout(timer);

    if (res.status === 401 || res.status === 403) throw new Error('Authentication failed. Check your API key.');
    if (res.status === 404) throw new Error('Model or endpoint not found.');
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new Error(`Provider returned HTTP ${res.status}: ${text.slice(0, 300) || 'no details'}`);
    }

    const data: unknown = await res.json();
    const obj = data as { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
    if (obj.error) throw new Error(`Provider error: ${obj.error.message}`);
    const choice = obj.choices?.[0];
    const message = choice?.message;
    const content = message && typeof message.content === 'string' ? message.content : '';
    try {
      return JSON.parse(content);
    } catch {
      throw new Error('The provider returned an answer Tufan Cleaner could not read. Please try again.');
    }
  }

  // Anthropic protocol
  const anthropicBase = base.replace(/\/v\d+$/i, '');
  const endpoint = anthropicBase.endsWith('/v1/messages') ? anthropicBase : `${anthropicBase}/v1/messages`;
  const body = {
    model: profile.model,
    max_tokens: 16000,
    messages: [{ role: 'user', content: userMsg }],
    temperature: 0.3,
    stream: false,
    system: req.system,
  };
  const anthropicHeaders: Record<string, string> = { ...headers };
  if (apiKey) anthropicHeaders['x-api-key'] = apiKey;
  anthropicHeaders['anthropic-version'] = '2023-06-01';
  delete anthropicHeaders.Authorization;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  const res = await fetch(endpoint, { method: 'POST', headers: anthropicHeaders, body: JSON.stringify(body), signal: ctrl.signal });
  clearTimeout(timer);

  if (res.status === 401 || res.status === 403) throw new Error('Authentication failed. Check your API key.');
  if (res.status === 404) throw new Error('Model or endpoint not found.');
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Provider returned HTTP ${res.status}: ${text.slice(0, 300) || 'no details'}`);
  }

  const data: unknown = await res.json();
  const obj = data as { content?: { type?: string; text?: string }[]; error?: { type?: string; message?: string } };
  if (obj.error) throw new Error(`Provider error: ${obj.error.message}`);
  const text = obj.content?.map((b) => (typeof b?.text === 'string' ? b.text : '')).join('') ?? '';
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The provider returned an answer Tufan Cleaner could not read. Please try again.');
  }
}

export type { CustomProfile } from '../../../shared/types';
// Self-hosted, OpenAI-compatible providers (FreeLLMAPI, OmniRoute, LM Studio, …).
// The user supplies a base URL + API key; we speak the OpenAI wire format:
//   GET  {baseUrl}/models           -> { data: [{ id }] }
//   POST {baseUrl}/chat/completions -> { choices: [{ message: { content } }] }
import type { ChatMessageInput, CustomTestResult } from '../../../shared/types';
import type { ProviderRequest } from '../ai';

const TIMEOUT_MS = 60_000;
const TEST_TIMEOUT_MS = 20_000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Trim, drop a pasted endpoint suffix, and require http(s). Throws a user-readable error. */
export function normalizeBaseUrl(raw: string): string {
  const trimmed = typeof raw === 'string' ? raw.trim() : '';
  if (!trimmed) throw new Error('Enter the base URL of your provider, for example http://localhost:3000/v1');
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`);
  } catch {
    throw new Error('That base URL does not look like a valid URL.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('The base URL must start with http:// or https://');
  }
  if (url.username || url.password) throw new Error('Put the API key in the API key field, not inside the base URL.');
  let path = url.pathname.replace(/\/+$/, '');
  path = path.replace(/\/(chat\/completions|completions|models)$/i, '');
  return `${url.origin}${path}`;
}

/** Candidate API roots: as given, plus …/v1 when the user pasted the bare host. */
function roots(baseUrl: string): string[] {
  const base = normalizeBaseUrl(baseUrl);
  return /\/v\d+$/i.test(base) ? [base] : [base, `${base}/v1`];
}

function headers(apiKey: string): Record<string, string> {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (apiKey.trim()) h.authorization = `Bearer ${apiKey.trim()}`;
  return h;
}

function friendlyStatus(status: number, what: string): Error {
  if (status === 401 || status === 403) return new Error('The provider rejected the API key. Check the key and try again.');
  if (status === 404) return new Error(`The provider has no ${what} endpoint at that base URL. Check the base URL (it usually ends with /v1).`);
  if (status === 429) return new Error('The provider is rate-limiting requests. Wait a moment and try again.');
  if (status >= 500) return new Error(`The provider returned a server error (${status}). Check that it is running.`);
  return new Error(`The provider returned an error (${status}).`);
}

async function request(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new Error('The provider took too long to answer. Check that it is running and reachable.');
    }
    throw new Error('Could not reach the provider. Check the base URL and that the server is running.');
  }
}

function parseModels(body: unknown): string[] {
  const ids: string[] = [];
  const push = (v: unknown) => {
    if (typeof v === 'string' && v.trim() && !ids.includes(v.trim())) ids.push(v.trim());
  };
  if (isRecord(body)) {
    for (const list of [body.data, body.models]) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (typeof item === 'string') push(item);
        else if (isRecord(item)) push(item.id ?? item.name ?? item.model);
      }
    }
  } else if (Array.isArray(body)) {
    for (const item of body) {
      if (typeof item === 'string') push(item);
      else if (isRecord(item)) push(item.id ?? item.name ?? item.model);
    }
  }
  return ids.slice(0, 500);
}

/** GET {baseUrl}/models (trying …/v1/models too). Throws a user-readable error. */
export async function fetchCustomModels(baseUrl: string, apiKey: string): Promise<string[]> {
  let lastError: Error | null = null;
  for (const root of roots(baseUrl)) {
    const res = await request(`${root}/models`, { method: 'GET', headers: headers(apiKey) }, TEST_TIMEOUT_MS);
    if (res.ok) {
      const models = parseModels(await res.json().catch(() => null));
      if (models.length) return models;
      throw new Error('Connected, but the provider returned no models. Check that a model is loaded/configured there.');
    }
    lastError = friendlyStatus(res.status, 'models');
    if (res.status !== 404) throw lastError; // only a 404 is worth retrying under /v1
  }
  throw lastError ?? new Error('Could not fetch models from the provider.');
}

/** Test button: a models fetch that reports instead of throwing. */
export async function testCustomProvider(baseUrl: string, apiKey: string): Promise<CustomTestResult> {
  try {
    const models = await fetchCustomModels(baseUrl, apiKey);
    return { ok: true, message: `Connected — ${models.length} model${models.length === 1 ? '' : 's'} available.`, models };
  } catch (err) {
    return { ok: false, message: err instanceof Error ? err.message : 'Connection test failed.', models: [] };
  }
}

type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

function toOpenAiMessages(system: string, messages: ChatMessageInput[]): { role: string; content: string | ContentPart[] }[] {
  const out: { role: string; content: string | ContentPart[] }[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    const parts: ContentPart[] = [];
    let text = m.text;
    for (const a of m.attachments ?? []) {
      if (a.dataUrl) {
        parts.push({ type: 'image_url', image_url: { url: a.dataUrl } });
      } else if (typeof a.text === 'string') {
        text += `\n\n--- Attached file: ${a.name} ---\n${a.text}\n--- End of ${a.name} ---`;
      }
    }
    if (parts.length) out.push({ role: m.role, content: [{ type: 'text', text: text || 'Please look at the attached image.' }, ...parts] });
    else out.push({ role: m.role, content: text });
  }
  return out;
}

async function chatCompletion(
  baseUrl: string,
  apiKey: string,
  model: string,
  messages: { role: string; content: string | ContentPart[] }[],
  jsonMode: boolean,
): Promise<string> {
  let lastError: Error | null = null;
  for (const root of roots(baseUrl)) {
    const body: Record<string, unknown> = { model, messages, stream: false };
    if (jsonMode) body.response_format = { type: 'json_object' };
    const res = await request(
      `${root}/chat/completions`,
      { method: 'POST', headers: headers(apiKey), body: JSON.stringify(body) },
      TIMEOUT_MS,
    );
    if (res.ok) {
      const data: unknown = await res.json().catch(() => null);
      const choice = isRecord(data) && Array.isArray(data.choices) && isRecord(data.choices[0]) ? data.choices[0] : null;
      const message = choice && isRecord(choice.message) ? choice.message : null;
      const content = message?.content;
      if (typeof content === 'string' && content.trim()) return content;
      // some gateways return content as an array of parts
      if (Array.isArray(content)) {
        const joined = content
          .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
          .join('')
          .trim();
        if (joined) return joined;
      }
      throw new Error('The provider sent an empty answer. Try again, or pick a different model.');
    }
    const detail = await res.text().catch(() => '');
    lastError = friendlyStatus(res.status, 'chat');
    if (res.status === 400 && detail) {
      lastError = new Error(`The provider could not process this request: ${detail.slice(0, 240)}`);
    }
    if (res.status !== 404) throw lastError;
  }
  throw lastError ?? new Error('The provider could not answer.');
}

export interface CustomEndpoint {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** Free-form chat (with image/file attachments) against the saved custom provider. */
export async function chatWithCustom(ep: CustomEndpoint, system: string, messages: ChatMessageInput[]): Promise<string> {
  return chatCompletion(ep.baseUrl, ep.apiKey, ep.model, toOpenAiMessages(system, messages), false);
}

/** Disk-advice mode: same JSON contract as Claude/ChatGPT, parsed leniently. */
export async function askCustom(ep: CustomEndpoint, req: ProviderRequest): Promise<unknown> {
  const messages = [
    { role: 'system', content: req.system },
    { role: 'user', content: req.user },
  ];
  let content: string;
  try {
    content = await chatCompletion(ep.baseUrl, ep.apiKey, ep.model, messages, true);
  } catch (err) {
    // many self-hosted gateways reject response_format; retry without it
    if (err instanceof Error && /could not process|error \(400\)/i.test(err.message)) {
      content = await chatCompletion(ep.baseUrl, ep.apiKey, ep.model, messages, false);
    } else {
      throw err;
    }
  }
  const cleaned = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        /* fall through */
      }
    }
    throw new Error('The provider sent an answer Tufan Cleaner could not read. Please try again.');
  }
}

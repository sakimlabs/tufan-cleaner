import { app, safeStorage } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AiProvider, Background, CustomProviderConfig, CustomProviderInput, Settings, Theme } from '../../shared/types';
import { normalizeBaseUrl } from './aiProviders/custom';

type StoredSettings = Omit<Settings, 'hasClaudeKey' | 'hasOpenAiKey' | 'hasCustomKey'>;
type StoredKeys = Partial<Record<AiProvider, string>>;

const DEFAULTS: StoredSettings = {
  aiProvider: 'claude',
  background: 'mist',
  theme: 'system',
  largeFileMinMb: 500,
  confirmBeforeClean: true,
  customProvider: null,
};

const PROVIDERS: readonly AiProvider[] = ['claude', 'chatgpt', 'custom'];
const BACKGROUNDS: readonly Background[] = ['mist', 'grid', 'dots', 'grain'];
const THEMES: readonly Theme[] = ['light', 'dark', 'system'];
const MIN_LARGE_MB = 10;
const MAX_LARGE_MB = 100_000;

let cachedSettings: StoredSettings | null = null;
let cachedKeys: StoredKeys | null = null;
let writeChain: Promise<unknown> = Promise.resolve();

const dataDir = () => app.getPath('userData');
const settingsFile = () => path.join(dataDir(), 'settings.json');
const keysFile = () => path.join(dataDir(), 'keys.json');

async function readJson(file: string): Promise<unknown> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Write to a temp file and rename, so a crash never leaves a half-written file behind. Writes are serialized. */
function writeJson(file: string, value: unknown): Promise<void> {
  const run = async () => {
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmp, file);
  };
  const next = writeChain.then(run, run);
  writeChain = next.catch(() => undefined);
  return next;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A saved custom provider: name + base URL + model (the key lives in keys.json, encrypted). */
export function validateCustomConfig(value: unknown): CustomProviderConfig {
  if (!isRecord(value)) throw new Error('Custom provider settings must be an object.');
  const name = typeof value.name === 'string' ? value.name.trim() : '';
  if (!name || name.length > 80) throw new Error('Give the custom provider a name (up to 80 characters).');
  const model = typeof value.model === 'string' ? value.model.trim() : '';
  if (!model || model.length > 200) throw new Error('Fetch the models and select one, or type a model name.');
  return { name, baseUrl: normalizeBaseUrl(typeof value.baseUrl === 'string' ? value.baseUrl : ''), model };
}

/** Returns only the valid fields of an untrusted patch. Throws on a field that is present but invalid. */
function validatePatch(patch: unknown): Partial<StoredSettings> {
  if (!isRecord(patch)) throw new Error('Settings update must be an object.');
  const out: Partial<StoredSettings> = {};
  for (const [key, value] of Object.entries(patch)) {
    switch (key) {
      case 'aiProvider':
        if (!PROVIDERS.includes(value as AiProvider)) throw new Error('Unknown assistant provider.');
        out.aiProvider = value as AiProvider;
        break;
      case 'background':
        if (!BACKGROUNDS.includes(value as Background)) throw new Error('Unknown background style.');
        out.background = value as Background;
        break;
      case 'theme':
        if (!THEMES.includes(value as Theme)) throw new Error('Unknown appearance.');
        out.theme = value as Theme;
        break;
      case 'largeFileMinMb':
        if (typeof value !== 'number' || !Number.isFinite(value) || value < MIN_LARGE_MB || value > MAX_LARGE_MB) {
          throw new Error(`Large file size must be between ${MIN_LARGE_MB} MB and ${MAX_LARGE_MB} MB.`);
        }
        out.largeFileMinMb = Math.round(value);
        break;
      case 'customProvider':
        out.customProvider = value === null ? null : validateCustomConfig(value);
        break;
      case 'confirmBeforeClean':
        if (typeof value !== 'boolean') throw new Error('Confirm before clean must be on or off.');
        out.confirmBeforeClean = value;
        break;
      default:
        // hasClaudeKey / hasOpenAiKey / hasCustomKey and anything else are not writable here.
        break;
    }
  }
  return out;
}

/** Lenient version for data read from disk: bad fields fall back to defaults instead of throwing. */
function sanitizeStored(raw: unknown): StoredSettings {
  const result: StoredSettings = { ...DEFAULTS };
  if (!isRecord(raw)) return result;
  for (const [key, value] of Object.entries(raw)) {
    try {
      Object.assign(result, validatePatch({ [key]: value }));
    } catch {
      // keep the default
    }
  }
  return result;
}

async function loadSettings(): Promise<StoredSettings> {
  if (!cachedSettings) cachedSettings = sanitizeStored(await readJson(settingsFile()));
  return cachedSettings;
}

async function loadKeys(): Promise<StoredKeys> {
  if (cachedKeys) return cachedKeys;
  const raw = await readJson(keysFile());
  const keys: StoredKeys = {};
  if (isRecord(raw)) {
    for (const p of PROVIDERS) {
      const v = raw[p];
      if (typeof v === 'string' && v.length > 0) keys[p] = v;
    }
  }
  cachedKeys = keys;
  return keys;
}

function encryptionReady(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  // On Linux without a keyring Electron falls back to a hardcoded password, which is not real protection.
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return false;
  return true;
}

async function toPublic(): Promise<Settings> {
  const [s, keys] = await Promise.all([loadSettings(), loadKeys()]);
  return { ...s, hasClaudeKey: Boolean(keys.claude), hasOpenAiKey: Boolean(keys.chatgpt), hasCustomKey: Boolean(keys.custom) };
}

export async function getSettings(): Promise<Settings> {
  return toPublic();
}

export async function setSettings(patch: Partial<StoredSettings>): Promise<Settings> {
  const valid = validatePatch(patch);
  const next = { ...(await loadSettings()), ...valid };
  await writeJson(settingsFile(), next);
  cachedSettings = next;
  return toPublic();
}

function checkKey(provider: AiProvider, key: string): string {
  const trimmed = key.trim();
  // self-hosted gateways often use short keys, so 'custom' only needs to be non-empty text
  const min = provider === 'custom' ? 1 : 20;
  if (trimmed.length < min || trimmed.length > 512 || /\s/.test(trimmed)) {
    throw new Error(
      provider === 'custom'
        ? 'That API key does not look valid (no spaces, up to 512 characters).'
        : `That does not look like a valid ${provider === 'claude' ? 'Claude' : 'OpenAI'} API key.`,
    );
  }
  return trimmed;
}

export async function setApiKey(provider: AiProvider, key: string | null): Promise<Settings> {
  if (!PROVIDERS.includes(provider)) throw new Error('Unknown assistant provider.');
  if (key !== null && typeof key !== 'string') throw new Error('API key must be text.');
  const keys = { ...(await loadKeys()) };

  if (key === null || key.trim() === '') {
    delete keys[provider];
  } else {
    const clean = checkKey(provider, key);
    if (!encryptionReady()) {
      throw new Error('Secure storage is not available on this system, so the key was not saved.');
    }
    keys[provider] = safeStorage.encryptString(clean).toString('base64');
  }

  await writeJson(keysFile(), keys);
  cachedKeys = keys;
  return toPublic();
}

/** Main-process only. Never send the result to the renderer or write it to a log. */
export async function getApiKey(provider: AiProvider): Promise<string | null> {
  const stored = (await loadKeys())[provider];
  if (!stored) return null;
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available right now, so the saved API key cannot be read.');
  }
  try {
    return safeStorage.decryptString(Buffer.from(stored, 'base64'));
  } catch {
    throw new Error('The saved API key could not be unlocked. Please add it again in Settings.');
  }
}

/** Save a custom provider and make it the active assistant. A blank key keeps the saved one (or none). */
export async function saveCustomProvider(input: CustomProviderInput): Promise<Settings> {
  const config = validateCustomConfig(input);
  const keys = { ...(await loadKeys()) };
  const rawKey = typeof input?.apiKey === 'string' ? input.apiKey.trim() : '';
  if (rawKey) {
    const clean = checkKey('custom', rawKey);
    if (!encryptionReady()) {
      throw new Error('Secure storage is not available on this system, so the key was not saved.');
    }
    keys.custom = safeStorage.encryptString(clean).toString('base64');
    await writeJson(keysFile(), keys);
    cachedKeys = keys;
  }
  const next: StoredSettings = { ...(await loadSettings()), customProvider: config, aiProvider: 'custom' };
  await writeJson(settingsFile(), next);
  cachedSettings = next;
  return toPublic();
}

export async function removeCustomProvider(): Promise<Settings> {
  const keys = { ...(await loadKeys()) };
  delete keys.custom;
  await writeJson(keysFile(), keys);
  cachedKeys = keys;
  const current = await loadSettings();
  const next: StoredSettings = {
    ...current,
    customProvider: null,
    aiProvider: current.aiProvider === 'custom' ? 'claude' : current.aiProvider,
  };
  await writeJson(settingsFile(), next);
  cachedSettings = next;
  return toPublic();
}

/** Main-process only: the saved custom provider plus its decrypted key ('' when the gateway needs none). */
export async function getCustomProvider(): Promise<(CustomProviderConfig & { apiKey: string }) | null> {
  const { customProvider } = await loadSettings();
  if (!customProvider) return null;
  const apiKey = (await getApiKey('custom')) ?? '';
  return { ...customProvider, apiKey };
}

import { app, safeStorage } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AiProvider, Background, Settings, Theme, CustomProfile, CustomProviderConfig, CustomCredential } from '../../shared/types';
import { validateCustomProfile } from './aiProviders/custom';
import type { CustomProfile as CustomProfileType } from '../../shared/types';

type StoredSettings = Omit<Settings, 'hasClaudeKey' | 'hasOpenAiKey' | 'hasCustomKey'> & { hasCustomKey?: boolean };
type StoredKeys = Partial<Record<AiProvider, string>>;

const DEFAULTS: StoredSettings = {
  aiProvider: 'claude',
  background: 'mist',
  theme: 'system',
  largeFileMinMb: 500,
  confirmBeforeClean: true,
};

const PROVIDERS: readonly AiProvider[] = ['claude', 'chatgpt', 'custom'];
const BACKGROUNDS: readonly Background[] = ['mist', 'grid', 'dots', 'grain'];
const THEMES: readonly Theme[] = ['light', 'dark', 'system'];
const MIN_LARGE_MB = 10;
const MAX_LARGE_MB = 100_000;

let cachedSettings: StoredSettings | null = null;
let cachedKeys: StoredKeys | null = null;
let cachedCustomProfiles: CustomProviderConfig | null = null;
let cachedCustomCredentials: CustomCredential[] | null = null;
let writeChain: Promise<unknown> = Promise.resolve();

const dataDir = () => app.getPath('userData');
const settingsFile = () => path.join(dataDir(), 'settings.json');
const keysFile = () => path.join(dataDir(), 'keys.json');
const customProfilesFile = () => path.join(dataDir(), 'custom-profiles.json');
const customCredentialsFile = () => path.join(dataDir(), 'custom-credentials.json');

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
      case 'confirmBeforeClean':
        if (typeof value !== 'boolean') throw new Error('Confirm before clean must be on or off.');
        out.confirmBeforeClean = value;
        break;
      default:
        // hasClaudeKey / hasOpenAiKey and anything else are not writable here.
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

async function loadCustomProfiles(): Promise<CustomProviderConfig> {
  if (cachedCustomProfiles) return cachedCustomProfiles;
  const raw = await readJson(customProfilesFile());
  const config: CustomProviderConfig = { profiles: [], activeProfileId: null };
  if (isRecord(raw)) {
    if (Array.isArray(raw.profiles)) {
      config.profiles = raw.profiles.filter((p): p is CustomProfile =>
        isRecord(p) &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        (p.protocol === 'openai' || p.protocol === 'anthropic') &&
        typeof p.baseUrl === 'string' &&
        typeof p.model === 'string' &&
        (!p.headers || isRecord(p.headers))
      );
    }
    if (typeof raw.activeProfileId === 'string' || raw.activeProfileId === null) {
      config.activeProfileId = raw.activeProfileId;
    }
  }
  cachedCustomProfiles = config;
  return config;
}

async function loadCustomCredentials(): Promise<CustomCredential[]> {
  if (cachedCustomCredentials) return cachedCustomCredentials;
  const raw = await readJson(customCredentialsFile());
  const creds: CustomCredential[] = [];
  if (isRecord(raw) && Array.isArray(raw.credentials)) {
    for (const c of raw.credentials) {
      if (isRecord(c) && typeof c.profileId === 'string' && typeof c.encryptedKey === 'string') {
        creds.push({ profileId: c.profileId, encryptedKey: c.encryptedKey });
      }
    }
  }
  cachedCustomCredentials = creds;
  return creds;
}

function encryptionReady(): boolean {
  if (!safeStorage.isEncryptionAvailable()) return false;
  // On Linux without a keyring Electron falls back to a hardcoded password, which is not real protection.
  if (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text') return false;
  return true;
}

function encryptKey(plaintext: string): string {
  if (!encryptionReady()) {
    throw new Error('Secure storage is not available on this system, so the key was not saved.');
  }
  return safeStorage.encryptString(plaintext).toString('base64');
}

function decryptKey(encryptedBase64: string): string {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure storage is not available right now, so the saved API key cannot be read.');
  }
  try {
    return safeStorage.decryptString(Buffer.from(encryptedBase64, 'base64'));
  } catch {
    throw new Error('The saved API key could not be unlocked. Please add it again in Settings.');
  }
}

/** Migrate any plaintext apiKey from existing profiles into the encrypted credential store. */
async function migratePlaintextCredentials(): Promise<void> {
  const config = await loadCustomProfiles();
  const creds = await loadCustomCredentials();
  let changed = false;

  for (const profile of config.profiles) {
    // Check if this profile already has a credential
    const hasCred = creds.some((c) => c.profileId === profile.id);
    if (hasCred) continue;

    // Check for plaintext apiKey in the profile (from old format)
    const oldProfile = profile as CustomProfile & { apiKey?: string };
    if (oldProfile.apiKey && oldProfile.apiKey.trim().length > 0) {
      if (!encryptionReady()) {
        // Cannot migrate securely - leave in place but log a warning (not exposed to renderer)
        console.warn(`[Tufan Cleaner] Cannot migrate API key for profile ${profile.id}: secure storage unavailable`);
        continue;
      }
      try {
        const encrypted = encryptKey(oldProfile.apiKey.trim());
        creds.push({ profileId: profile.id, encryptedKey: encrypted });
        changed = true;
        // Don't log the key itself
        console.log(`[Tufan Cleaner] Migrated API key for profile ${profile.id} to encrypted storage`);
      } catch (e) {
        console.error(`[Tufan Cleaner] Failed to migrate API key for profile ${profile.id}:`, e);
      }
    }
  }

  if (changed) {
    await writeJson(customCredentialsFile(), { credentials: creds });
    cachedCustomCredentials = creds;
  }
}

export async function getCustomProfiles(): Promise<CustomProviderConfig> {
  // Ensure migration runs before returning profiles
  await migratePlaintextCredentials();
  return loadCustomProfiles();
}

export async function setCustomProfiles(config: CustomProviderConfig): Promise<CustomProviderConfig> {
  const validProfiles = config.profiles.filter((p: CustomProfileType) => {
    const errors = validateCustomProfile(p);
    return errors.length === 0;
  });
  const activeProfileId = validProfiles.some((p: CustomProfileType) => p.id === config.activeProfileId)
    ? config.activeProfileId
    : validProfiles[0]?.id ?? null;
  const next = { profiles: validProfiles, activeProfileId };
  await writeJson(customProfilesFile(), next);
  cachedCustomProfiles = next;
  return next;
}

export async function addCustomProfile(profile: CustomProfile): Promise<CustomProviderConfig> {
  const current = await loadCustomProfiles();
  if (current.profiles.some((p: CustomProfileType) => p.id === profile.id)) {
    throw new Error('A profile with this ID already exists.');
  }
  const errors = validateCustomProfile(profile);
  if (errors.length > 0) throw new Error(errors.join(' '));
  return setCustomProfiles({ ...current, profiles: [...current.profiles, profile] });
}

export async function updateCustomProfile(id: string, updates: Partial<CustomProfile>): Promise<CustomProviderConfig> {
  const current = await loadCustomProfiles();
  const idx = current.profiles.findIndex((p: CustomProfileType) => p.id === id);
  if (idx === -1) throw new Error('Profile not found.');
  const updated = { ...current.profiles[idx], ...updates };
  const errors = validateCustomProfile(updated);
  if (errors.length > 0) throw new Error(errors.join(' '));
  const profiles = [...current.profiles];
  profiles[idx] = updated;
  return setCustomProfiles({ ...current, profiles });
}

export async function deleteCustomProfile(id: string): Promise<CustomProviderConfig> {
  const current = await loadCustomProfiles();
  const profiles = current.profiles.filter((p: CustomProfileType) => p.id !== id);
  const activeProfileId = current.activeProfileId === id ? (profiles[0]?.id ?? null) : current.activeProfileId;
  // Also remove any associated credential
  await deleteCustomProfileKey(id);
  return setCustomProfiles({ profiles, activeProfileId });
}

export async function setActiveCustomProfile(id: string | null): Promise<CustomProviderConfig> {
  const current = await loadCustomProfiles();
  if (id !== null && !current.profiles.some((p: CustomProfileType) => p.id === id)) {
    throw new Error('Profile not found.');
  }
  return setCustomProfiles({ ...current, activeProfileId: id });
}

/** Save/update the encrypted API key for a custom profile. Key is never returned to renderer. */
export async function setCustomProfileKey(profileId: string, key: string | null): Promise<void> {
  const creds = await loadCustomCredentials();
  const idx = creds.findIndex((c) => c.profileId === profileId);

  if (key === null || key.trim() === '') {
    if (idx !== -1) {
      creds.splice(idx, 1);
      await writeJson(customCredentialsFile(), { credentials: creds });
      cachedCustomCredentials = creds;
    }
    return;
  }

  const clean = key.trim();
  if (clean.length < 20 || clean.length > 1024 || /\s/.test(clean)) {
    throw new Error('That does not look like a valid API key.');
  }
  if (!encryptionReady()) {
    throw new Error('Secure storage is not available on this system, so the key was not saved.');
  }

  const encrypted = encryptKey(clean);
  if (idx !== -1) {
    creds[idx].encryptedKey = encrypted;
  } else {
    creds.push({ profileId, encryptedKey: encrypted });
  }
  await writeJson(customCredentialsFile(), { credentials: creds });
  cachedCustomCredentials = creds;
}

/** Check if a custom profile has a stored credential (no key returned). */
export async function hasCustomProfileKey(profileId: string): Promise<boolean> {
  const creds = await loadCustomCredentials();
  return creds.some((c) => c.profileId === profileId);
}

/** Main-process only. Returns the decrypted key for internal use, or null if none. Never send to renderer or write to log. */
export async function getCustomProfileKey(profileId: string): Promise<string | null> {
  const creds = await loadCustomCredentials();
  const cred = creds.find((c) => c.profileId === profileId);
  if (!cred) return null;
  return decryptKey(cred.encryptedKey);
}

/** Delete credential for a profile (internal use). */
export async function deleteCustomProfileKey(profileId: string): Promise<void> {
  const creds = await loadCustomCredentials();
  const idx = creds.findIndex((c) => c.profileId === profileId);
  if (idx !== -1) {
    creds.splice(idx, 1);
    await writeJson(customCredentialsFile(), { credentials: creds });
    cachedCustomCredentials = creds;
  }
}

function checkKey(provider: AiProvider, key: string): string {
  const trimmed = key.trim();
  if (trimmed.length < 20 || trimmed.length > 512 || /\s/.test(trimmed)) {
    const name = provider === 'claude' ? 'Claude' : provider === 'chatgpt' ? 'OpenAI' : 'Custom';
    throw new Error(`That does not look like a valid ${name} API key.`);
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

async function toPublic(): Promise<Settings> {
  const [s, keys] = await Promise.all([loadSettings(), loadKeys()]);
  const customConfig = await loadCustomProfiles();
  let hasActiveCustomKey = false;
  if (customConfig.activeProfileId) {
    hasActiveCustomKey = await hasCustomProfileKey(customConfig.activeProfileId);
  }
  return { ...s, hasClaudeKey: Boolean(keys.claude), hasOpenAiKey: Boolean(keys.chatgpt), hasCustomKey: hasActiveCustomKey };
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
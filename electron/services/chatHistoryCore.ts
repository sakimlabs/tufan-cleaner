// Pure chat-history logic (no Electron imports, so it can be unit-tested headlessly).
// Chats live only on the user's PC, in the app's userData folder.
import type { AiProvider, ChatSession, StoredChatMessage } from '../../shared/types';

export const MAX_CHATS = 100;
export const MAX_MESSAGES_PER_CHAT = 500;
const PROVIDERS: readonly AiProvider[] = ['claude', 'chatgpt', 'custom'];
const MAX_TEXT = 200_000;
const MAX_ATTACHMENT_TEXT = 200_000;
const MAX_ATTACHMENT_DATA_URL = 14_000_000; // ~10 MB image as a data URL

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, max: number): string | null => (typeof v === 'string' && v.length <= max ? v : null);
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Title from the first user message, like other chat apps. */
export function chatTitle(messages: StoredChatMessage[]): string {
  const first = messages.find((m) => m.role === 'user' && m.text.trim());
  const text = first && first.role === 'user' ? first.text.trim().replace(/\s+/g, ' ') : '';
  if (!text) return 'New chat';
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

function sanitizeAttachment(raw: unknown): StoredChatMessage extends never ? never : { name: string; mimeType: string; dataUrl?: string; text?: string } | null {
  if (!isRecord(raw)) return null;
  const name = str(raw.name, 300);
  const mimeType = str(raw.mimeType, 120);
  if (name === null || mimeType === null) return null;
  const out: { name: string; mimeType: string; dataUrl?: string; text?: string } = { name, mimeType };
  const dataUrl = str(raw.dataUrl, MAX_ATTACHMENT_DATA_URL);
  if (dataUrl && dataUrl.startsWith('data:')) out.dataUrl = dataUrl;
  const text = str(raw.text, MAX_ATTACHMENT_TEXT);
  if (text !== null) out.text = text;
  return out;
}

function sanitizeMessage(raw: unknown): StoredChatMessage | null {
  if (!isRecord(raw)) return null;
  const id = num(raw.id);
  if (id === null) return null;
  switch (raw.role) {
    case 'user': {
      const text = str(raw.text, MAX_TEXT);
      if (text === null) return null;
      const attachments = Array.isArray(raw.attachments)
        ? raw.attachments.slice(0, 5).map(sanitizeAttachment).filter((a) => a !== null)
        : [];
      return { id, role: 'user', text, ...(attachments.length ? { attachments } : {}) };
    }
    case 'ai-text': {
      const text = str(raw.text, MAX_TEXT);
      const by = str(raw.by, 200);
      return text === null || by === null ? null : { id, role: 'ai-text', text, by };
    }
    case 'err': {
      const text = str(raw.text, MAX_TEXT);
      return text === null ? null : { id, role: 'err', text };
    }
    case 'ai': {
      if (!isRecord(raw.advice)) return null;
      const answer = str(raw.advice.answer, MAX_TEXT);
      const provider = PROVIDERS.includes(raw.advice.provider as AiProvider) ? (raw.advice.provider as AiProvider) : null;
      if (answer === null || provider === null) return null;
      const suggestions = Array.isArray(raw.advice.suggestions)
        ? raw.advice.suggestions
            .slice(0, 50)
            .filter(isRecord)
            .map((s) => ({
              path: str(s.path, 4096) ?? '',
              verdict: (['safe', 'review', 'keep'].includes(s.verdict as string) ? s.verdict : 'review') as 'safe' | 'review' | 'keep',
              reason: str(s.reason, 2000) ?? '',
            }))
            .filter((s) => s.path)
        : [];
      return { id, role: 'ai', advice: { answer, suggestions, provider } };
    }
    default:
      return null;
  }
}

/** Validate one chat from the renderer or from disk. Returns null when it is not a usable chat. */
export function sanitizeChat(raw: unknown): ChatSession | null {
  if (!isRecord(raw)) return null;
  const id = str(raw.id, 100);
  if (!id) return null;
  const provider = PROVIDERS.includes(raw.provider as AiProvider) ? (raw.provider as AiProvider) : 'claude';
  const messages = Array.isArray(raw.messages)
    ? raw.messages.slice(-MAX_MESSAGES_PER_CHAT).map(sanitizeMessage).filter((m) => m !== null)
    : [];
  if (!messages.length) return null;
  const now = Date.now();
  const createdAt = num(raw.createdAt) ?? now;
  const updatedAt = num(raw.updatedAt) ?? createdAt;
  const title = str(raw.title, 120)?.trim() || chatTitle(messages);
  return { id, title, provider, createdAt, updatedAt, messages };
}

/** Whole stored file -> clean list, newest first, capped. */
export function sanitizeChats(raw: unknown): ChatSession[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const chats: ChatSession[] = [];
  for (const item of raw) {
    const chat = sanitizeChat(item);
    if (chat && !seen.has(chat.id)) {
      seen.add(chat.id);
      chats.push(chat);
    }
  }
  return chats.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
}

/** Insert or replace one chat; returns the new list, newest first. */
export function upsertChat(chats: ChatSession[], chat: ChatSession): ChatSession[] {
  return [chat, ...chats.filter((c) => c.id !== chat.id)]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_CHATS);
}

export function removeChat(chats: ChatSession[], id: string): ChatSession[] {
  return chats.filter((c) => c.id !== id);
}

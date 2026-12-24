import { app } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ChatSession } from '../../shared/types';
import { removeChat, sanitizeChat, sanitizeChats, upsertChat } from './chatHistoryCore';

// Assistant chat history: local only, in userData/chat-history.json.
const historyFile = () => path.join(app.getPath('userData'), 'chat-history.json');

let cached: ChatSession[] | null = null;
let writeChain: Promise<unknown> = Promise.resolve();

async function load(): Promise<ChatSession[]> {
  if (cached) return cached;
  try {
    cached = sanitizeChats(JSON.parse(await fs.readFile(historyFile(), 'utf8')));
  } catch {
    cached = [];
  }
  return cached;
}

/** Atomic write (temp file + rename), serialized like settings writes. */
function persist(chats: ChatSession[]): Promise<void> {
  const run = async () => {
    const file = historyFile();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(chats), { encoding: 'utf8', mode: 0o600 });
    await fs.rename(tmp, file);
  };
  const next = writeChain.then(run, run);
  writeChain = next.catch(() => undefined);
  return next;
}

export async function listChats(): Promise<ChatSession[]> {
  return load();
}

export async function saveChat(chat: ChatSession): Promise<ChatSession[]> {
  const clean = sanitizeChat(chat);
  if (!clean) return load(); // nothing worth saving (e.g. an empty chat)
  cached = upsertChat(await load(), clean);
  await persist(cached);
  return cached;
}

export async function deleteChat(id: string): Promise<ChatSession[]> {
  if (typeof id !== 'string') throw new Error('Chat id must be text.');
  cached = removeChat(await load(), id);
  await persist(cached);
  return cached;
}

export async function clearChats(): Promise<ChatSession[]> {
  cached = [];
  await persist(cached);
  return cached;
}

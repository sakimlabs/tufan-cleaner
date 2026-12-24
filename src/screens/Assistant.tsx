import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { AiAdvice, AiContext, AiProvider, ChatAttachment, ChatMessageInput, ChatSession } from '../../shared/types';
import { CustomProviderForm } from '../components/CustomProviderForm';
import { api } from '../api';
import { BrandMark, Icon } from '../components/Icon';
import { ScreenHead, Segmented } from '../components/ui';
import { shortPath } from '../lib/format';
import { useStore } from '../state';
import './system.css';
import './support.css';

type NewMsg =
  | { role: 'user'; text: string; attachments?: ChatAttachment[] }
  | { role: 'ai'; advice: AiAdvice }
  | { role: 'ai-text'; text: string; by: string }
  | { role: 'err'; text: string };
type Msg = NewMsg & { id: number };

type LargeCtx = NonNullable<AiContext['largeFiles']>;

const PROVIDERS: Record<'claude' | 'chatgpt', { name: string; keyUrl: string; placeholder: string }> = {
  claude: { name: 'Claude', keyUrl: 'https://console.anthropic.com/settings/keys', placeholder: 'sk-ant-...' },
  chatgpt: { name: 'ChatGPT', keyUrl: 'https://platform.openai.com/api-keys', placeholder: 'sk-...' },
};

const SUGGESTIONS = ['What can I safely delete?', 'Why is my disk so full?', "Which large files haven't I used in a year?"];
const PRIVACY = 'Only file names, paths and sizes are shared — never file contents.';
const LARGE_MIN = 500 * 1024 * 1024;

const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const baseName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

function KeySetup({ provider }: { provider: 'claude' | 'chatgpt' }) {
  const { setApiKey, toast } = useStore();
  const [key, setKey] = useState('');
  const [saving, setSaving] = useState(false);
  const info = PROVIDERS[provider];

  const save = async () => {
    const k = key.trim();
    if (!k) return;
    setSaving(true);
    try {
      await setApiKey(provider, k);
      setKey('');
      toast(`${info.name} is ready`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the key', 'err');
    } finally {
      setSaving(false);
    }
  };

  const openKeys = () => {
    api.openExternal(info.keyUrl).catch(() => toast('Could not open the browser', 'err'));
  };

  return (
    <section className="card-w panel sy-setup rise">
      <span className="sy-orb" style={{ width: 52, height: 52, borderRadius: 18 }}>
        <Icon name="lock" />
      </span>
      <h3>Connect {info.name}</h3>
      <p>
        The assistant uses your own {info.name} API key. It is stored securely on this computer and only sent to {info.name}.
      </p>
      <div className="sy-keyrow">
        <input
          className="input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder={`Paste your key (${info.placeholder})`}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save();
          }}
          aria-label={`${info.name} API key`}
        />
        <button type="button" className="btn primary" onClick={() => void save()} disabled={saving || !key.trim()}>
          {saving ? <span className="spinner on-ink" /> : <Icon name="check" />}
          Save key
        </button>
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <button type="button" className="sy-link" onClick={openKeys}>
          Get a key
          <Icon name="arrow" />
        </button>
        <span className="sy-privacy">
          <Icon name="shield" />
          {PRIVACY}
        </span>
      </div>
    </section>
  );
}

export default function Assistant() {
  const { settings, updateSettings, junk, spaces, disk, system, toast, go, refreshDisk } = useStore();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [largeFiles, setLargeFiles] = useState<LargeCtx | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [trashing, setTrashing] = useState<string | null>(null);
  const [trashed, setTrashed] = useState<Set<string>>(() => new Set());
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [configuring, setConfiguring] = useState(false);
  const [chats, setChats] = useState<ChatSession[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const activeChatRef = useRef<{ id: string; createdAt: number } | null>(null);
  const suppressSave = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const nextId = useRef(1);

  const provider = settings?.aiProvider ?? 'claude';
  const custom = settings?.customProvider ?? null;
  const providerName = provider === 'custom' ? (custom?.name ?? 'Custom') : PROVIDERS[provider].name;
  const hasKey = settings
    ? provider === 'claude'
      ? settings.hasClaudeKey
      : provider === 'chatgpt'
        ? settings.hasOpenAiKey
        : !!custom
    : false;
  const ready = !!settings && hasKey && !configuring;

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages, asking]);

  // Chat history lives on this PC only (userData); load it once.
  useEffect(() => {
    api.listChats().then(setChats).catch(() => undefined);
  }, []);

  // Save the open chat whenever it changes (debounced).
  useEffect(() => {
    if (!messages.length || suppressSave.current) {
      suppressSave.current = false;
      return;
    }
    const t = setTimeout(() => {
      if (!activeChatRef.current) {
        activeChatRef.current = { id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, createdAt: Date.now() };
        setActiveChatId(activeChatRef.current.id);
      }
      const first = messages.find((m) => m.role === 'user' && m.text.trim());
      const title = first && first.role === 'user' ? first.text.trim().replace(/\s+/g, ' ').slice(0, 60) : 'New chat';
      api
        .saveChat({
          id: activeChatRef.current.id,
          title,
          provider,
          createdAt: activeChatRef.current.createdAt,
          updatedAt: Date.now(),
          messages,
        })
        .then(setChats)
        .catch(() => undefined);
    }, 400);
    return () => clearTimeout(t);
    // provider is read for the saved record; re-saving on provider switch alone is harmless
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages]);

  const newChat = () => {
    activeChatRef.current = null;
    setActiveChatId(null);
    setMessages([]);
    setAttachments([]);
    setText('');
    setShowHistory(false);
  };

  const openChat = (chat: ChatSession) => {
    suppressSave.current = true;
    activeChatRef.current = { id: chat.id, createdAt: chat.createdAt };
    setActiveChatId(chat.id);
    nextId.current = Math.max(0, ...chat.messages.map((m) => m.id)) + 1;
    setMessages(chat.messages);
    setAttachments([]);
    setShowHistory(false);
    if (chat.provider !== provider) void switchProvider(chat.provider);
  };

  const deleteChat = async (id: string) => {
    try {
      setChats(await api.deleteChat(id));
      if (activeChatRef.current?.id === id) newChat();
      toast('Chat deleted');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not delete the chat', 'err');
    }
  };

  const clearHistory = async () => {
    try {
      setChats(await api.clearChats());
      newChat();
      toast('Chat history cleared');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not clear the history', 'err');
    }
  };

  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const switchProvider = async (p: AiProvider) => {
    if (p === provider) return;
    setSwitching(true);
    try {
      await updateSettings({ aiProvider: p });
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not switch the assistant', 'err');
    } finally {
      setSwitching(false);
    }
  };

  const getLargeFiles = async (): Promise<LargeCtx> => {
    if (largeFiles) return largeFiles;
    try {
      const found = await api.scanLargeFiles(LARGE_MIN);
      const ctx = [...found]
        .sort((a, b) => b.size - a.size)
        .slice(0, 60)
        .map((f) => ({ path: f.path, size: f.size, modified: f.modified }));
      setLargeFiles(ctx);
      return ctx;
    } catch {
      return [];
    }
  };

  const push = (m: NewMsg) => {
    const id = nextId.current++;
    setMessages((prev) => [...prev, { ...m, id }]);
  };

  const send = async (raw: string) => {
    const q = raw.trim();
    const atts = provider === 'custom' ? attachments : [];
    if ((!q && !atts.length) || asking) return;
    if (!ready) {
      toast(provider === 'custom' ? 'Configure your custom provider first' : `Add your ${providerName} key first`, 'err');
      return;
    }
    setText('');
    setAttachments([]);
    push({ role: 'user', text: q, attachments: atts.length ? atts : undefined });
    setAsking(true);
    try {
      if (provider === 'custom') {
        const history: ChatMessageInput[] = messages.flatMap((m): ChatMessageInput[] => {
          if (m.role === 'user') return [{ role: 'user', text: m.text, attachments: m.attachments }];
          if (m.role === 'ai') return [{ role: 'assistant', text: m.advice.answer }];
          if (m.role === 'ai-text') return [{ role: 'assistant', text: m.text }];
          return [];
        });
        const res = await api.chatCustom([...history, { role: 'user', text: q, attachments: atts }]);
        push({ role: 'ai-text', text: res.answer, by: `${res.providerName} · ${res.model}` });
        return;
      }
      const context: AiContext = {
        junk: (junk ?? []).filter((j) => j.size > 0).map((j) => ({ name: j.name, size: j.size, locations: j.locations })),
        spaces: (spaces?.children ?? []).slice(0, 40).map((c) => ({ name: c.name, size: c.size })),
        disk: disk ? { total: disk.total, free: disk.free } : undefined,
        largeFiles: await getLargeFiles(),
      };
      const advice = await api.askAi(q, context);
      push({ role: 'ai', advice });
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'The assistant could not answer';
      push({ role: 'err', text: msg });
      toast(msg, 'err');
    } finally {
      setAsking(false);
    }
  };

  const onPickFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    for (const file of files.slice(0, 5)) {
      try {
        if (file.type.startsWith('image/')) {
          if (file.size > 10 * 1024 * 1024) throw new Error(`"${file.name}" is over 10 MB.`);
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
            reader.readAsDataURL(file);
          });
          setAttachments((prev) => [...prev, { name: file.name, mimeType: file.type, dataUrl }].slice(0, 5));
        } else if (file.type.startsWith('text/') || /\.(md|json|csv|log|ya?ml|toml|ini|xml|html?|css|jsx?|tsx?|py|sh|bat|ps1)$/i.test(file.name)) {
          const text = (await file.text()).slice(0, 200_000);
          setAttachments((prev) => [...prev, { name: file.name, mimeType: file.type || 'text/plain', text }].slice(0, 5));
        } else {
          toast(`"${file.name}" can't be shared — images and text files work.`, 'err');
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : 'Could not attach that file', 'err');
      }
    }
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send(text);
    }
  };

  const known = new Set((largeFiles ?? []).map((f) => norm(f.path)));
  const home = system?.homeDir ?? '';
  // the assistant sees display paths with ~, so it may answer with them too
  const expand = (p: string) => (/^~([\\/]|$)/.test(p) && home ? home + p.slice(1) : p);
  const junkRoots = (junk ?? []).flatMap((j) => j.locations.map((l) => norm(expand(l))));
  const isJunkPath = (p: string) => {
    const n = norm(p);
    return junkRoots.some((r) => r && (n === r || n.startsWith(r + '/')));
  };

  const reveal = (p: string) => {
    api.revealPath(p).catch(() => toast('Could not show that item', 'err'));
  };

  const moveToTrash = async (key: string, p: string) => {
    setConfirm(null);
    setTrashing(key);
    try {
      const res = await api.trashPaths([p]);
      if (res.removed > 0) {
        setTrashed((s) => new Set(s).add(norm(p)));
        setLargeFiles((fs) => (fs ? fs.filter((f) => norm(f.path) !== norm(p)) : fs));
        toast(`Moved ${baseName(p)} to Trash — you can restore it from there`);
        void refreshDisk();
      } else {
        toast(res.skipped[0] ?? `Could not move ${baseName(p)} to Trash`, 'err');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : `Could not move ${baseName(p)} to Trash`, 'err');
    } finally {
      setTrashing(null);
    }
  };

  return (
    <div className="screen">
      <ScreenHead title="Assistant" sub="Ask about your disk in plain words. You get clear advice, and nothing is removed without your say.">
        {settings && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {switching && <span className="spinner" />}
            <button type="button" className="btn small ghost" onClick={newChat} title="Start a new chat">
              <Icon name="plus" />
              New chat
            </button>
            <button
              type="button"
              className="btn small ghost"
              onClick={() => setShowHistory((v) => !v)}
              aria-expanded={showHistory}
              title="Saved chats on this PC"
            >
              <Icon name="history" />
              History{chats.length ? ` (${chats.length})` : ''}
            </button>
            <Segmented<AiProvider>
              label="Assistant provider"
              value={provider}
              onChange={(p) => void switchProvider(p)}
              options={[
                { value: 'claude', label: 'Claude' },
                { value: 'chatgpt', label: 'ChatGPT' },
                { value: 'custom', label: custom?.name ?? 'Custom' },
              ]}
            />
          </div>
        )}
      </ScreenHead>

      {showHistory && (
        <section className="card-w panel sy-history rise" aria-label="Chat history">
          <div className="sy-history-head">
            <b>Chat history</b>
            <span>Saved on this PC only</span>
            <span style={{ flex: 1 }} />
            {chats.length > 0 && (
              <button type="button" className="btn small ghost" onClick={() => void clearHistory()}>
                <Icon name="trash" />
                Clear all
              </button>
            )}
          </div>
          {chats.length === 0 ? (
            <p className="sy-history-empty">No saved chats yet. Your conversations will appear here.</p>
          ) : (
            <ul className="sy-history-list">
              {chats.map((c) => (
                <li key={c.id} className={c.id === activeChatId ? 'on' : undefined}>
                  <button type="button" className="sy-history-open" onClick={() => openChat(c)}>
                    <span className="sy-history-title">{c.title}</span>
                    <small>
                      {c.provider === 'custom' ? (custom?.name ?? 'Custom') : PROVIDERS[c.provider].name} ·{' '}
                      {new Date(c.updatedAt).toLocaleString()} · {c.messages.length} messages
                    </small>
                  </button>
                  <button
                    type="button"
                    className="btn small ghost sy-history-del"
                    onClick={() => void deleteChat(c.id)}
                    aria-label={`Delete chat: ${c.title}`}
                    title="Delete this chat"
                  >
                    <Icon name="trash" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <div className="sy-chat">
        {!settings ? (
          <div className="sy-center">
            <span className="spinner" />
            Getting the assistant ready
          </div>
        ) : provider === 'custom' && (!custom || configuring) ? (
          <section className="card-w panel sy-setup rise" style={{ maxWidth: 760 }}>
            <h3>Custom provider</h3>
            <p>
              Use your own self-hosted AI gateway — FreeLLMAPI, OmniRoute or any OpenAI-compatible server. Test the connection,
              fetch its models, pick one, then Save and Use. You can chat and share files and images.
            </p>
            <CustomProviderForm onSaved={() => setConfiguring(false)} />
            {custom && (
              <button type="button" className="btn small ghost" onClick={() => setConfiguring(false)}>
                Cancel
              </button>
            )}
          </section>
        ) : !hasKey ? (
          <KeySetup provider={provider as 'claude' | 'chatgpt'} />
        ) : messages.length === 0 && !asking ? (
          <div className="sy-intro rise">
            <BrandMark size={72} />
            <h2>What would you like to know?</h2>
            <p>
              {provider === 'custom'
                ? `Chat with ${providerName} (${custom?.model}). Attach images or text files with the + button and ask about them.`
                : 'I can look at your scan results, the biggest folders and large files, then suggest what is safe to remove and what is worth keeping.'}
            </p>
            <span className="sy-privacy">
              <Icon name="shield" />
              {provider === 'custom' ? 'Messages and attachments go only to your own provider.' : PRIVACY}
            </span>
          </div>
        ) : null}

        {provider === 'custom' && custom && !configuring && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <span className="tag safe">{custom.name}</span>
            <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>
              {custom.model} · {custom.baseUrl}
            </span>
            <button type="button" className="btn small ghost" onClick={() => setConfiguring(true)}>
              <Icon name="gear" />
              Configure custom provider
            </button>
          </div>
        )}

        {messages.map((m) => {
          if (m.role === 'user') {
            return (
              <div key={m.id} className="sy-msg user">
                <div className="sy-bubble">
                  {m.text}
                  {m.attachments && m.attachments.length > 0 && (
                    <div className="sy-bubble-atts">
                      {m.attachments.map((a, i) =>
                        a.dataUrl ? (
                          <img key={i} src={a.dataUrl} alt={a.name} />
                        ) : (
                          <span key={i} className="sy-bubble-file">
                            <Icon name="file" />
                            {a.name}
                          </span>
                        ),
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          }
          if (m.role === 'ai-text') {
            return (
              <div key={m.id} className="sy-msg">
                <span className="sy-ai-ico">
                  <Icon name="assist" />
                </span>
                <div className="sy-ai-body">
                <span className="sy-by">{m.by}</span>
                  <div className="sy-bubble">{m.text}</div>
                </div>
              </div>
            );
          }
          if (m.role === 'err') {
            return (
              <div key={m.id} className="sy-msg err">
                <span className="sy-ai-ico">
                  <Icon name="warning" />
                </span>
                <div className="sy-ai-body">
                  <div className="sy-bubble">{m.text}</div>
                </div>
              </div>
            );
          }
          const { advice } = m;
          return (
            <div key={m.id} className="sy-msg">
              <span className="sy-ai-ico">
                <Icon name="assist" />
              </span>
              <div className="sy-ai-body">
                <span className="sy-by">
                    {advice.provider === 'custom' ? providerName : (PROVIDERS[advice.provider]?.name ?? 'Assistant')}
                  </span>
                <div className="sy-bubble">{advice.answer}</div>
                {advice.suggestions.length > 0 && (
                  <div className="sy-sugs">
                    {advice.suggestions.map((s, i) => {
                      const key = `${m.id}:${i}`;
                      const full = expand(s.path);
                      const n = norm(full);
                      const gone = trashed.has(n);
                      const canTrash = s.verdict === 'safe' && known.has(n) && !gone;
                      const junkish = !known.has(n) && isJunkPath(full);
                      return (
                        <div key={key} className={`sy-sug${gone ? ' sy-gone' : ''}`}>
                          <span className="chip-ico">
                            <Icon name={junkish ? 'folder' : 'file'} />
                          </span>
                          <div className="sy-sug-main">
                            <div className="sy-sug-top">
                              <b>{baseName(s.path)}</b>
                              <span className={`tag ${s.verdict}`}>
                                {s.verdict === 'safe' ? 'Safe to remove' : s.verdict === 'review' ? 'Review first' : 'Keep'}
                              </span>
                            </div>
                            <div className="sy-sug-path" title={s.path}>
                              {shortPath(full, home)}
                            </div>
                            <div className="sy-sug-why">{s.reason}</div>
                            <div className="sy-sug-act">
                              {gone ? (
                                <span className="sy-lock">
                                  <Icon name="check" />
                                  Moved to Trash
                                </span>
                              ) : (
                                <>
                                  <button type="button" className="btn small" onClick={() => reveal(full)}>
                                    <Icon name="reveal" />
                                    Reveal
                                  </button>
                                  {canTrash &&
                                    (trashing === key ? (
                                      <span className="sy-lock">
                                        <span className="spinner" />
                                        Moving to Trash
                                      </span>
                                    ) : confirm === key ? (
                                      <div className="sy-confirm">
                                        <span>Move to Trash? You can restore it.</span>
                                        <button type="button" className="btn small ghost" onClick={() => setConfirm(null)}>
                                          Cancel
                                        </button>
                                        <button type="button" className="btn small danger" onClick={() => void moveToTrash(key, full)}>
                                          Move
                                        </button>
                                      </div>
                                    ) : (
                                      <button type="button" className="btn small" disabled={trashing !== null} onClick={() => setConfirm(key)}>
                                        <Icon name="trash" />
                                        Move to Trash
                                      </button>
                                    ))}
                                  {junkish && s.verdict !== 'keep' && (
                                    <button type="button" className="btn small ghost" onClick={() => go('cleanup')}>
                                      Clean in Cleanup
                                      <Icon name="arrow" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {asking && (
          <div className="sy-msg">
            <span className="sy-ai-ico">
              <Icon name="assist" />
            </span>
            <div className="sy-bubble" style={{ padding: 0 }} role="status" aria-label="Thinking">
              <span className="sy-dots">
                <i />
                <i />
                <i />
              </span>
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      <div className="sy-composer">
        <div className="sy-chips">
          {SUGGESTIONS.map((s) => (
            <button key={s} type="button" disabled={!ready || asking} onClick={() => void send(s)}>
              <Icon name="spark" />
              {s}
            </button>
          ))}
        </div>
        {provider === 'custom' && attachments.length > 0 && (
          <div className="sy-attach-row">
            {attachments.map((a, i) => (
              <span key={i} className="sy-attach-chip">
                {a.dataUrl ? <img src={a.dataUrl} alt="" /> : <Icon name="file" />}
                {a.name}
                <button
                  type="button"
                  aria-label={`Remove ${a.name}`}
                  onClick={() => setAttachments((prev) => prev.filter((_, j) => j !== i))}
                >
                  <Icon name="close" />
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="sy-box">
          {provider === 'custom' && (
            <>
              <input ref={fileRef} type="file" multiple hidden onChange={(e) => void onPickFiles(e)} aria-label="Attach files or images" />
              <button
                type="button"
                className="sy-attach-btn"
                disabled={!ready || asking}
                onClick={() => fileRef.current?.click()}
                aria-label="Attach a file or image"
                title="Attach a file or image"
              >
                <Icon name="plus" />
              </button>
            </>
          )}
          <textarea
            ref={taRef}
            className="sy-ta"
            rows={1}
            placeholder={
              ready
                ? provider === 'custom'
                  ? `Message ${providerName} — attach files or images with +`
                  : 'Ask anything about your disk'
                : provider === 'custom'
                  ? 'Configure your custom provider to start'
                  : `Add your ${providerName} key to start`
            }
            value={text}
            disabled={!ready}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            aria-label="Message"
          />
          <button
            type="button"
            className="sy-send"
            disabled={!ready || asking || (!text.trim() && !attachments.length)}
            onClick={() => void send(text)}
            aria-label="Send"
          >
            {asking ? <span className="spinner" style={{ borderColor: 'rgba(255,255,255,0.35)', borderTopColor: '#fff' }} /> : <Icon name="arrow" />}
          </button>
        </div>
        <div className="sy-hint">
          Enter to send · Shift+Enter for a new line{provider === 'custom' ? ' · + attaches files and images' : ''}
        </div>
      </div>
    </div>
  );
}

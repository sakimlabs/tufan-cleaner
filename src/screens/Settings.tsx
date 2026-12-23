import { useState, useEffect } from 'react';
import type { AiProvider, Background, Settings as SettingsData, Theme, CustomProfile, IconName } from '../../shared/types';
import { api } from '../api';
import { BrandMark, Icon } from '../components/Icon';
import { ScreenHead, Segmented, Toggle } from '../components/ui';
import { useStore } from '../state';
import './system.css';

type Patch = Partial<Omit<SettingsData, 'hasClaudeKey' | 'hasOpenAiKey' | 'hasCustomKey'>>;

const BACKGROUNDS: { value: Background; label: string }[] = [
  { value: 'mist', label: 'Mist' },
  { value: 'grid', label: 'Grid' },
  { value: 'dots', label: 'Dots' },
  { value: 'grain', label: 'Grain' },
];

const THEMES: { value: Theme; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
];

const SIZES = ['100', '250', '500', '1000'] as const;
type SizeOpt = (typeof SIZES)[number];

const PROVIDERS: { id: AiProvider; name: string; keyUrl: string }[] = [
  { id: 'claude', name: 'Claude', keyUrl: 'https://console.anthropic.com/settings/keys' },
  { id: 'chatgpt', name: 'ChatGPT', keyUrl: 'https://platform.openai.com/api-keys' },
  { id: 'custom', name: 'Custom', keyUrl: '' },
];

const PLATFORM: Record<string, string> = { win32: 'Windows', darwin: 'macOS', linux: 'Linux' };

function osLabel(platform: string, version: string) {
  const name = PLATFORM[platform] ?? platform;
  return version.toLowerCase().includes(name.toLowerCase()) ? version : `${name} ${version}`.trim();
}

function KeyRow({ id, name, keyUrl, has }: { id: AiProvider; name: string; keyUrl: string; has: boolean }) {
  const { setApiKey, toast } = useStore();
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);

  const apply = async (value: string | null) => {
    setBusy(true);
    try {
      await setApiKey(id, value);
      toast(value ? `${name} key saved` : `${name} key removed`);
      setEditing(false);
      setKey('');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update the key', 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sy-opt col">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <span className="chip-ico">
          <Icon name={has ? 'lock' : 'assist'} />
        </span>
        <div className="grow">
          <b>{name}</b>
          <small>{has ? 'Key saved on this computer' : 'No key yet'}</small>
        </div>
        <span className={`tag${has ? ' safe' : ''}`}>{has ? 'Connected' : 'Not set'}</span>
        {busy && !editing ? (
          <span className="spinner" />
        ) : (
          !editing && (
            <>
              <button type="button" className="btn small" onClick={() => setEditing(true)}>
                {has ? 'Replace' : 'Add key'}
              </button>
              {has && (
                <button type="button" className="btn small ghost danger" onClick={() => void apply(null)}>
                  Remove
                </button>
              )}
            </>
          )
        )}
      </div>
      {editing && (
        <div className="sy-keyrow rise">
          <input
            className="input"
            type="password"
            autoFocus
            autoComplete="off"
            spellCheck={false}
            placeholder={`Paste your ${name} key`}
            value={key}
            onChange={(e) => setKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && key.trim()) void apply(key.trim());
              if (e.key === 'Escape') setEditing(false);
            }}
            aria-label={`${name} API key`}
          />
          <button type="button" className="btn small primary" disabled={busy || !key.trim()} onClick={() => void apply(key.trim())}>
            {busy ? <span className="spinner on-ink" style={{ width: 14, height: 14 }} /> : 'Save'}
          </button>
          <button type="button" className="btn small ghost" onClick={() => setEditing(false)} disabled={busy}>
            Cancel
          </button>
          <button
            type="button"
            className="sy-link"
            onClick={() => api.openExternal(keyUrl).catch(() => toast('Could not open the browser', 'err'))}
          >
            Get a key
            <Icon name="arrow" />
          </button>
        </div>
      )}
    </div>
  );
}

const PROTOCOLS: { value: 'openai' | 'anthropic'; label: string }[] = [
  { value: 'openai', label: 'OpenAI-compatible' },
  { value: 'anthropic', label: 'Anthropic-compatible' },
];

function CustomProfilesSection() {
  const { toast } = useStore();
  const [profiles, setProfiles] = useState<CustomProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [keyStatus, setKeyStatus] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Partial<CustomProfile>>({ protocol: 'openai' });

  // Load profiles on mount
  useEffect(() => {
    let mounted = true;
    api.getCustomProfiles().then((config) => {
      if (mounted) {
        setProfiles(config.profiles);
        setActiveProfileId(config.activeProfileId);
        // Check key status for each profile
        Promise.all(
          config.profiles.map(async (p) => {
            const hasKey = await api.hasCustomProfileKey(p.id);
            return [p.id, hasKey] as const;
          })
        ).then((results) => {
          if (mounted) {
            setKeyStatus(Object.fromEntries(results));
          }
        });
        setLoading(false);
      }
    }).catch(() => {
      if (mounted) setLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  const handleAdd = async () => {
    const errors: string[] = [];
    if (!form.id?.trim()) errors.push('ID is required.');
    if (!form.name?.trim()) errors.push('Name is required.');
    if (!form.baseUrl?.trim()) errors.push('Base URL is required.');
    else {
      try { new URL(form.baseUrl); } catch { errors.push('Base URL must be a valid URL.'); }
    }
    if (!form.model?.trim()) errors.push('Model is required.');
    if (profiles.some((p) => p.id === form.id)) errors.push('A profile with this ID already exists.');

    if (errors.length > 0) {
      toast(errors.join(' '), 'err');
      return;
    }

    setSaving('add');
    try {
      const next = await api.addCustomProfile(form as CustomProfile);
      setProfiles(next.profiles);
      setActiveProfileId(next.activeProfileId);
      setForm({ protocol: 'openai' });
      setEditingId(null);
      toast('Profile added');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not add profile', 'err');
    } finally {
      setSaving(null);
    }
  };

  const handleUpdate = async (id: string) => {
    const errors: string[] = [];
    if (!form.name?.trim()) errors.push('Name is required.');
    if (!form.baseUrl?.trim()) errors.push('Base URL is required.');
    else {
      try { new URL(form.baseUrl); } catch { errors.push('Base URL must be a valid URL.'); }
    }
    if (!form.model?.trim()) errors.push('Model is required.');

    if (errors.length > 0) {
      toast(errors.join(' '), 'err');
      return;
    }

    setSaving('update');
    try {
      const next = await api.updateCustomProfile(id, form);
      setProfiles(next.profiles);
      setActiveProfileId(next.activeProfileId);
      setEditingId(null);
      setForm({ protocol: 'openai' });
      toast('Profile updated');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update profile', 'err');
    } finally {
      setSaving(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this profile?')) return;
    setSaving('delete');
    try {
      const next = await api.deleteCustomProfile(id);
      setProfiles(next.profiles);
      setActiveProfileId(next.activeProfileId);
      toast('Profile deleted');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not delete profile', 'err');
    } finally {
      setSaving(null);
    }
  };

  const handleSetKey = async (profileId: string, currentHasKey: boolean) => {
    const key = prompt(currentHasKey ? 'Enter new API key (leave blank to remove):' : 'Enter API key:');
    if (key === null) return; // User cancelled
    setSaving('key');
    try {
      await api.setCustomProfileKey(profileId, key.trim() || null);
      toast(key.trim() ? 'API key saved' : 'API key removed');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not update API key', 'err');
    } finally {
      setSaving(null);
    }
  };

  const startEdit = (profile: CustomProfile) => {
    setForm({ ...profile });
    setEditingId(profile.id);
  };

  const startAdd = () => {
    setForm({ protocol: 'openai' });
    setEditingId('new');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm({ protocol: 'openai' });
  };

  const handleTestConnection = async (profileId: string) => {
    setSaving('test');
    try {
      const result = await api.testCustomProvider(profileId);
      toast(`${result.status}: ${result.message}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Test failed', 'err');
    } finally {
      setSaving(null);
    }
  };

  const handleFetchModels = async (profileId: string) => {
    setSaving('fetch');
    try {
      const result = await api.discoverCustomModels(profileId);
      if (result.models.length > 0) {
        toast(`Found ${result.models.length} models`);
        // Pre-fill the first model if form doesn't have one
        setForm((prev) => ({ ...prev, model: prev.model || result.models[0] }));
      } else {
        toast(result.error || 'No models found', 'err');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not fetch models', 'err');
    } finally {
      setSaving(null);
    }
  };

  const handleSetActive = async (profileId: string) => {
    setSaving('active');
    try {
      const config = await api.setActiveCustomProfile(profileId);
      setProfiles(config.profiles);
      setActiveProfileId(config.activeProfileId);
      toast('Active profile changed');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not change active profile', 'err');
    } finally {
      setSaving(null);
    }
  };

  if (loading) {
    return <div className="sy-center"><span className="spinner" />Loading custom providers</div>;
  }

  return (
    <div className="sy-custom-profiles">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <span className="grow" />
        <button type="button" className="btn primary" onClick={startAdd} disabled={saving !== null}>
          <Icon name="plus" /> Add Profile
        </button>
      </div>

      {editingId && (
        <div className="card-w panel rise" style={{ marginBottom: 12 }}>
          <h4 style={{ margin: '0 0 12px' }}>{editingId === 'new' ? 'Add Profile' : 'Edit Profile'}</h4>
          <div className="sy-opt col" style={{ gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
            <div>
              <label className="input-label">ID</label>
              <input
                className="input"
                value={form.id ?? ''}
                onChange={(e) => setForm({ ...form, id: e.target.value })}
                disabled={editingId !== 'new' || saving !== null}
                placeholder="my-local-llm"
              />
              <small>Unique identifier (cannot be changed after creation)</small>
            </div>
            <div>
              <label className="input-label">Name</label>
              <input
                className="input"
                value={form.name ?? ''}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={saving !== null}
                placeholder="My Local LLM"
              />
            </div>
            <div>
              <label className="input-label">Icon</label>
              <select
                className="input"
                value={(form.icon as IconName) ?? ''}
                onChange={(e) => setForm({ ...form, icon: (e.target.value as IconName) || undefined })}
                disabled={saving !== null}
              >
                <option value="">Default (auto)</option>
                <option value="layers">Layers</option>
                <option value="assist">Assistant</option>
                <option value="chip">Chip</option>
                <option value="cloud">Cloud</option>
                <option value="globe">Globe</option>
                <option value="code">Code</option>
                <option value="spark">Spark</option>
                <option value="bubbles">Bubbles</option>
                <option value="lock">Lock</option>
                <option value="search">Search</option>
              </select>
              <small>Visual icon for this provider (optional)</small>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label className="input-label">Protocol</label>
              <Segmented<'openai' | 'anthropic'>
                label="Protocol"
                value={form.protocol ?? 'openai'}
                options={PROTOCOLS}
                onChange={(v) => setForm({ ...form, protocol: v })}
                disabled={saving !== null}
              />
            </div>
            <div>
              <label className="input-label">Model</label>
              <input
                className="input"
                value={form.model ?? ''}
                onChange={(e) => setForm({ ...form, model: e.target.value })}
                disabled={saving !== null}
                placeholder={form.protocol === 'anthropic' ? 'claude-3-5-sonnet-20241022' : 'gpt-4o-mini'}
              />
            </div>
          </div>
            <div>
              <label className="input-label">Base URL</label>
              <input
                className="input"
                value={form.baseUrl ?? ''}
                onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                disabled={saving !== null}
                placeholder={form.protocol === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'}
              />
              <small>The base URL of the API (e.g., http://localhost:11434/v1 for Ollama)</small>
            </div>
            {editingId !== 'new' && (
              <div style={{ display: 'flex', gap: 8, marginTop: 4 }}>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => handleTestConnection(form.id!)}
                  disabled={saving !== null || !form.baseUrl?.trim() || !form.model?.trim()}
                >
                  Test Connection
                </button>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => handleFetchModels(form.id!)}
                  disabled={saving !== null || !form.baseUrl?.trim()}
                >
                  Fetch Models
                </button>
              </div>
            )}
            <div>
              <label className="input-label">Custom Headers (optional, JSON)</label>
              <textarea
                className="input"
                rows={3}
                value={form.headers ? JSON.stringify(form.headers, null, 2) : ''}
                onChange={(e) => {
                  try {
                    setForm({ ...form, headers: e.target.value ? JSON.parse(e.target.value) : undefined });
                  } catch {
                    // Invalid JSON, ignore
                  }
                }}
                disabled={saving !== null}
                placeholder='{ "Authorization": "Bearer custom-token", "X-Organization": "my-org" }'
              />
              <small>Extra headers to send with each request. For OpenAI-compatible: use "Authorization" with "Bearer key". For Anthropic-compatible: use "x-api-key".</small>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <button type="button" className="btn ghost" onClick={cancelEdit} disabled={saving !== null}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => editingId === 'new' ? handleAdd() : handleUpdate(editingId!)}
                disabled={saving !== null}
              >
                {saving ? <span className="spinner on-ink" style={{ width: 14, height: 14 }} /> : (editingId === 'new' ? 'Add' : 'Save')}
              </button>
            </div>
          </div>
        </div>
      )}

      {profiles.length === 0 && !editingId && (
        <div className="card-w panel sy-center" style={{ padding: 24 }}>
          <Icon name="layers" style={{ fontSize: 32, opacity: 0.4, marginBottom: 8 }} />
          <p style={{ margin: '0 0 12px', color: 'var(--text-muted)' }}>No custom profiles yet</p>
          <button type="button" className="btn primary" onClick={startAdd}>
            <Icon name="plus" /> Add your first profile
          </button>
        </div>
      )}

      {profiles.map((profile) => {
        const currentHasKey = keyStatus[profile.id] ?? false;
        return (
          <div key={profile.id} className="card-w panel" style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="chip-ico">
                <Icon name={profile.icon ?? (profile.protocol === 'openai' ? 'layers' : 'assist')} />
              </span>
              <div className="grow">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <b>{profile.name}</b>
                  <span className={`tag ${profile.protocol === 'openai' ? '' : 'warn'}`}>
                    {profile.protocol === 'openai' ? 'OpenAI-compatible' : 'Anthropic-compatible'}
                  </span>
                  {activeProfileId === profile.id && (
                    <span className="tag safe">Active</span>
                  )}
                </div>
                <small style={{ display: 'block', marginTop: 4 }}>
                  {profile.baseUrl} · Model: {profile.model}
                </small>
                <small style={{ display: 'block', marginTop: 2 }}>
                  API Key: {currentHasKey ? '✓ Configured' : '✗ Not set'}
                </small>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {activeProfileId !== profile.id && (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => handleSetActive(profile.id)}
                    disabled={saving !== null}
                  >
                    Set Active
                  </button>
                )}
                <button
                  type="button"
                  className="btn small"
                  onClick={() => startEdit(profile)}
                  disabled={saving !== null}
                >
                  <Icon name="search" /> Edit
                </button>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => handleSetKey(profile.id, currentHasKey)}
                  disabled={saving !== null}
                >
                  <Icon name={currentHasKey ? 'lock' : 'plus'} /> {currentHasKey ? 'Change Key' : 'Add Key'}
                </button>
                <button
                  type="button"
                  className="btn small danger"
                  onClick={() => handleDelete(profile.id)}
                  disabled={saving !== null}
                >
                  <Icon name="trash" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Settings() {
  const { settings, updateSettings, system, go, toast } = useStore();
  const [saving, setSaving] = useState<string | null>(null);

  const save = async (field: string, patch: Patch) => {
    setSaving(field);
    try {
      await updateSettings(patch);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not save the setting', 'err');
    } finally {
      setSaving(null);
    }
  };

  const spin = (field: string) => (saving === field ? <span className="spinner" style={{ width: 16, height: 16 }} /> : null);

  if (!settings) {
    return (
      <div className="screen">
        <ScreenHead title="Settings" />
        <div className="card-w sy-center">
          <span className="spinner" />
          Loading your settings
        </div>
      </div>
    );
  }

  const sizeValue = String(settings.largeFileMinMb) as SizeOpt;

  return (
    <div className="screen">
      <ScreenHead title="Settings" sub="Make Tufan Cleaner feel like yours. Changes save right away." />

      <div className="sy-settings sy-stagger">
        <section className="card-w panel">
          <div className="sy-set-head">
            <span className="chip-ico">
              <Icon name="layers" />
            </span>
            <h2>Appearance</h2>
          </div>
          <div className="sy-opt">
            <div className="grow">
              <b>Theme</b>
              <small>{settings.theme === 'system' ? 'Follows your system, light or dark' : `Always ${settings.theme}`}</small>
            </div>
            {spin('theme')}
            <Segmented<Theme> label="Theme" value={settings.theme} options={THEMES} onChange={(v) => void save('theme', { theme: v })} />
          </div>
          <div className="sy-opt col">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="grow">
                <b>Background</b>
                <small>The canvas behind every screen</small>
              </div>
              {spin('background')}
              <Segmented<Background>
                label="Background"
                value={settings.background}
                options={BACKGROUNDS}
                onChange={(v) => void save('background', { background: v })}
              />
            </div>
            <div className="sy-swatches" aria-hidden="true">
              {BACKGROUNDS.map((b) => (
                <button
                  key={b.value}
                  type="button"
                  tabIndex={-1}
                  className={`sy-swatch ${b.value}`}
                  aria-pressed={settings.background === b.value}
                  onClick={() => void save('background', { background: b.value })}
                >
                  <span>{b.label}</span>
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="card-w panel">
          <div className="sy-set-head">
            <span className="chip-ico">
              <Icon name="broom" />
            </span>
            <h2>Cleaning</h2>
          </div>
          <div className="sy-opt">
            <div className="grow">
              <b>Ask before cleaning</b>
              <small>Show what will be removed and wait for your OK</small>
            </div>
            {spin('confirm')}
            <Toggle
              checked={settings.confirmBeforeClean}
              label="Ask before cleaning"
              onChange={(v) => void save('confirm', { confirmBeforeClean: v })}
            />
          </div>
          <div className="sy-opt col">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div className="grow">
                <b>Large file size</b>
                <small>Files bigger than this show up in Large Files</small>
              </div>
              {spin('large')}
            </div>
            <Segmented<SizeOpt>
              label="Large file size"
              value={sizeValue}
              options={SIZES.map((s) => ({ value: s, label: s === '1000' ? '1 GB' : `${s} MB` }))}
              onChange={(v) => void save('large', { largeFileMinMb: Number(v) })}
            />
          </div>
          <p className="sy-note" style={{ margin: '6px 0 0' }}>
            Caches and temporary files are deleted for good. Your own files always go to the Trash, so you can restore them.
          </p>
        </section>

        <section className="card-w panel sy-wide">
          <div className="sy-set-head">
            <span className="chip-ico">
              <Icon name="assist" />
            </span>
            <h2>Assistant</h2>
            <span style={{ flex: 1 }} />
            {spin('provider')}
            <Segmented<AiProvider>
              label="Assistant provider"
              value={settings.aiProvider}
              options={PROVIDERS.map((p) => ({ value: p.id, label: p.name }))}
              onChange={(v) => void save('provider', { aiProvider: v })}
            />
          </div>
          {PROVIDERS.map((p) => (
            <KeyRow
              key={p.id}
              id={p.id}
              name={p.name}
              keyUrl={p.keyUrl}
              has={p.id === 'claude' ? settings.hasClaudeKey : p.id === 'chatgpt' ? settings.hasOpenAiKey : settings.hasCustomKey}
            />
          ))}
          <p className="sy-privacy" style={{ margin: '8px 0 0' }}>
            <Icon name="shield" />
            Only file names, paths and sizes are shared — never file contents.
          </p>
        </section>

        <section className="card-w panel sy-wide">
          <div className="sy-set-head">
            <span className="chip-ico">
              <Icon name="layers" />
            </span>
            <h2>Custom Providers</h2>
          </div>
          <CustomProfilesSection />
          <p className="sy-note" style={{ margin: '8px 0 0' }}>
            Add OpenAI-compatible or Anthropic-compatible endpoints (e.g., local models, proxies, other providers).
          </p>
        </section>

        <section className="card-w panel sy-wide">
          <div className="sy-about">
            <BrandMark size={44} />
            <div className="grow">
              <h3>Tufan Cleaner</h3>
              <p className="mono">
                {system ? `Version ${system.appVersion} · ${osLabel(system.platform, system.osVersion)} · ${system.arch}` : 'Reading version'}
              </p>
              <span className="sy-love">
                <Icon name="heart" />
                Made with care, so your computer stays light.
              </span>
            </div>
            <button type="button" className="btn" onClick={() => go('feedback')}>
              <Icon name="chat" />
              Send feedback
            </button>
            <button type="button" className="btn primary" onClick={() => go('support')}>
              <Icon name="heart" style={{ color: '#ff8fc8' }} />
              Leave a tip
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

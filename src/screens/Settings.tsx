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

const PROTOCOL_ICONS: Record<'openai' | 'anthropic', IconName> = {
  openai: 'layers',
  anthropic: 'assist',
};

function CustomProfilesSection() {
  const { toast } = useStore();
  const [profiles, setProfiles] = useState<CustomProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [keyStatus, setKeyStatus] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<Partial<CustomProfile>>({ protocol: 'openai' });
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<Record<string, { status: string; message: string }>>({});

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

  const generateId = (name: string) => {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .substring(0, 32);
  };

  const handleAdd = async () => {
    const errors: string[] = [];
    if (!form.name?.trim()) errors.push('Name is required.');
    if (!form.baseUrl?.trim()) errors.push('Base URL is required.');
    else {
      try { new URL(form.baseUrl); } catch { errors.push('Base URL must be a valid URL.'); }
    }
    if (!form.model?.trim()) errors.push('Model is required.');

    const profileId = generateId(form.name || '');
    if (profiles.some((p) => p.id === profileId)) {
      // Append a suffix if collision
      let suffix = 2;
      let newId = `${profileId}-${suffix}`;
      while (profiles.some((p) => p.id === newId)) {
        suffix++;
        newId = `${profileId}-${suffix}`;
      }
      form.id = newId;
    } else {
      form.id = profileId;
    }

    if (errors.length > 0) {
      toast(errors.join(' '), 'err');
      return;
    }

    setSaving('add');
    try {
      const profileData = {
        id: form.id!,
        name: form.name!.trim(),
        protocol: form.protocol!,
        baseUrl: form.baseUrl!.trim(),
        model: form.model!.trim(),
      } as CustomProfile;

      const next = await api.addCustomProfile(profileData);
      setProfiles(next.profiles);
      setActiveProfileId(next.activeProfileId);
      // Save API key if provided
      if (apiKeyInput.trim()) {
        await api.setCustomProfileKey(profileData.id, apiKeyInput.trim());
      }
      setForm({ protocol: 'openai' });
      setApiKeyInput('');
      setShowKey(false);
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
      const profileData = {
        id,
        name: form.name!.trim(),
        protocol: form.protocol!,
        baseUrl: form.baseUrl!.trim(),
        model: form.model!.trim(),
      } as CustomProfile;

      const next = await api.updateCustomProfile(id, profileData);
      setProfiles(next.profiles);
      setActiveProfileId(next.activeProfileId);
      // Update API key if provided (empty means keep existing, null means remove)
      if (apiKeyInput.trim()) {
        await api.setCustomProfileKey(id, apiKeyInput.trim());
      } else if (editingId !== 'new' && !apiKeyInput && keyStatus[id]) {
        // User explicitly cleared the field - remove the key
        const shouldRemove = confirm('Remove the API key for this profile?');
        if (shouldRemove) {
          await api.setCustomProfileKey(id, null);
        }
      }
      setEditingId(null);
      setForm({ protocol: 'openai' });
      setApiKeyInput('');
      setShowKey(false);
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

  const startEdit = async (profile: CustomProfile) => {
    setForm({ ...profile });
    setEditingId(profile.id);
    setApiKeyInput('');
    setShowKey(false);
    const hasKey = await api.hasCustomProfileKey(profile.id);
    setKeyStatus((prev) => ({ ...prev, [profile.id]: hasKey }));
  };

  const startAdd = () => {
    setForm({ protocol: 'openai' });
    setEditingId('new');
    setApiKeyInput('');
    setShowKey(false);
    setTestResult({});
  };

  const cancelEdit = () => {
    setEditingId(null);
    setForm({ protocol: 'openai' });
    setApiKeyInput('');
    setShowKey(false);
    setTestResult({});
  };

  const handleTestConnection = async (profileId: string) => {
    setTestingId(profileId);
    try {
      const result = await api.testCustomProvider(profileId);
      setTestResult((prev) => ({ ...prev, [profileId]: result }));
      toast(`${result.status}: ${result.message}`);
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : 'Test failed';
      setTestResult((prev) => ({ ...prev, [profileId]: { status: 'Error', message: errMsg } }));
      toast(errMsg, 'err');
    } finally {
      setTestingId(null);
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
          <div className="sy-opt col" style={{ gap: 12 }}>
            {/* 1. Provider Name */}
            <div>
              <label className="input-label">Provider Name <span style={{ color: 'var(--accent)' }}>*</span></label>
              <input
                className="input"
                value={form.name ?? ''}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                disabled={saving !== null}
                placeholder="e.g., FreeLLMAPI"
                autoFocus
              />
              <small>Display name for this provider</small>
            </div>

            {/* 2. Base URL */}
            <div>
              <label className="input-label">Base URL <span style={{ color: 'var(--accent)' }}>*</span></label>
              <input
                className="input"
                value={form.baseUrl ?? ''}
                onChange={(e) => setForm({ ...form, baseUrl: e.target.value })}
                disabled={saving !== null}
                placeholder={form.protocol === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1'}
              />
              <small>The base URL of the API (e.g., http://192.168.166.70:31415/v1 for FreeLLMAPI)</small>
            </div>

            {/* 3. API Key (Optional) */}
            <div>
              <label className="input-label">API Key <span style={{ color: 'var(--text-muted)' }}>(Optional)</span></label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  className="input grow"
                  type={showKey ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="Leave empty for authentication-free endpoints"
                  value={apiKeyInput}
                  onChange={(e) => setApiKeyInput(e.target.value)}
                  disabled={saving !== null}
                  aria-label="API Key (Optional)"
                />
                <button
                  type="button"
                  className="btn small"
                  onClick={() => setShowKey(!showKey)}
                  disabled={saving !== null}
                  aria-label={showKey ? 'Hide API key' : 'Show API key'}
                >
                  <Icon name={showKey ? 'eye-off' : 'eye'} />
                </button>
              </div>
              <small style={{ marginTop: 4, color: 'var(--text-muted)' }}>
                {editingId !== 'new' && keyStatus[editingId]
                  ? 'Key is configured. Leave blank to keep current key. Clear field and save to remove.'
                  : 'Optional. Only required if the endpoint needs authentication.'}
              </small>
            </div>

            {/* 4. Protocol & Model Selection */}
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
                <label className="input-label">Model <span style={{ color: 'var(--accent)' }}>*</span></label>
                <input
                  className="input"
                  value={form.model ?? ''}
                  onChange={(e) => setForm({ ...form, model: e.target.value })}
                  disabled={saving !== null}
                  placeholder={form.protocol === 'anthropic' ? 'claude-3-5-sonnet-20241022' : 'gpt-4o-mini'}
                />
                <small>Model identifier (use Fetch Models to auto-discover)</small>
              </div>
            </div>

            {/* 5. Test Connection & Fetch Models */}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn small"
                onClick={() => handleFetchModels(editingId === 'new' ? form.id! : editingId!)}
                disabled={saving !== null || !form.baseUrl?.trim()}
              >
                <Icon name="search" /> Fetch Models
              </button>
              <button
                type="button"
                className={testingId ? 'btn small loading' : 'btn small'}
                onClick={() => handleTestConnection(editingId === 'new' ? form.id! : editingId!)}
                disabled={saving !== null || !form.baseUrl?.trim() || !form.model?.trim() || testingId !== null}
              >
                {testingId ? <span className="spinner on-ink" style={{ width: 14, height: 14 }} /> : <><Icon name="wifi" /> Test Connection</>}
              </button>
              {testResult[editingId === 'new' ? form.id! : editingId!] && (
                <span className="test-status" style={{ alignSelf: 'center', fontSize: 12, color: 'var(--text-muted)' }}>
                  Last test: {testResult[editingId === 'new' ? form.id! : editingId!].status}
                </span>
              )}
            </div>

            {/* 6. Save / Cancel */}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 4 }}>
              <button type="button" className="btn ghost" onClick={cancelEdit} disabled={saving !== null}>
                Cancel
              </button>
              <button
                type="button"
                className="btn primary"
                onClick={() => editingId === 'new' ? handleAdd() : handleUpdate(editingId!)}
                disabled={saving !== null || !form.name?.trim() || !form.baseUrl?.trim() || !form.model?.trim()}
              >
                {saving ? <span className="spinner on-ink" style={{ width: 14, height: 14 }} /> : (editingId === 'new' ? 'Add Profile' : 'Save Changes')}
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
        const profileTestResult = testResult[profile.id];
        const protocolIcon = PROTOCOL_ICONS[profile.protocol];
        return (
          <div key={profile.id} className="card-w panel" style={{ marginBottom: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <span className="chip-ico">
                <Icon name={protocolIcon} />
              </span>
              <div className="grow" style={{ minWidth: 200 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <b>{profile.name}</b>
                  <span className={`tag ${profile.protocol === 'openai' ? '' : 'warn'}`}>
                    {profile.protocol === 'openai' ? 'OpenAI-compatible' : 'Anthropic-compatible'}
                  </span>
                  {activeProfileId === profile.id && (
                    <span className="tag safe">Active</span>
                  )}
                </div>
                <small style={{ display: 'block', marginTop: 4, color: 'var(--text-muted)' }}>
                  {profile.baseUrl}
                </small>
                <small style={{ display: 'block', marginTop: 2 }}>
                  <strong>Model:</strong> {profile.model}
                </small>
                <small style={{ display: 'block', marginTop: 2 }}>
                  <strong>API Key:</strong>{' '}
                  {currentHasKey ? (
                    <span style={{ color: 'var(--success)' }}>✓ Configured</span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)' }}>Not required / Not configured</span>
                  )}
                </small>
                {profileTestResult && (
                  <small style={{ display: 'block', marginTop: 2 }}>
                    <strong>Last test:</strong>{' '}
                    <span style={{ color: profileTestResult.status === 'Success' ? 'var(--success)' : 'var(--error)' }}>
                      {profileTestResult.status}: {profileTestResult.message}
                    </span>
                  </small>
                )}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                {activeProfileId !== profile.id ? (
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => handleSetActive(profile.id)}
                    disabled={saving !== null}
                  >
                    <Icon name="check" /> Set Active
                  </button>
                ) : (
                  <span className="tag safe" style={{ cursor: 'default' }}>
                    <Icon name="check" /> Active
                  </span>
                )}
                <button
                  type="button"
                  className="btn small"
                  onClick={() => startEdit(profile)}
                  disabled={saving !== null}
                >
                  <Icon name="edit" /> Edit
                </button>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => handleTestConnection(profile.id)}
                  disabled={saving !== null || testingId === profile.id}
                >
                  {testingId === profile.id ? (
                    <span className="spinner on-ink" style={{ width: 14, height: 14 }} />
                  ) : (
                    <>
                      <Icon name="wifi" /> Test
                    </>
                  )}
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

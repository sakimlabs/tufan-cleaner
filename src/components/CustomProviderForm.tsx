import { useState } from 'react';
import { api } from '../api';
import { useStore } from '../state';
import { Icon } from './Icon';

/**
 * Configure a self-hosted, OpenAI-compatible provider (FreeLLMAPI, OmniRoute, …):
 * name + base URL + API key, then Test / Fetch Models, pick a model, Save and Use.
 * Used in the Assistant screen and in Settings.
 */
export function CustomProviderForm({ onSaved }: { onSaved?: () => void }) {
  const { settings, applySettings, toast } = useStore();
  const saved = settings?.customProvider ?? null;
  const [name, setName] = useState(saved?.name ?? '');
  const [baseUrl, setBaseUrl] = useState(saved?.baseUrl ?? '');
  const [apiKey, setApiKey] = useState('');
  const [models, setModels] = useState<string[]>(saved?.model ? [saved.model] : []);
  const [model, setModel] = useState(saved?.model ?? '');
  const [busy, setBusy] = useState<'test' | 'fetch' | 'save' | 'remove' | null>(null);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const canProbe = baseUrl.trim().length > 0 && busy === null;
  const canSave = name.trim().length > 0 && baseUrl.trim().length > 0 && model.trim().length > 0 && busy === null;

  const applyModels = (list: string[]) => {
    setModels(list);
    if (list.length && !list.includes(model)) setModel(list[0]);
  };

  const test = async () => {
    setBusy('test');
    setStatus(null);
    try {
      const res = await api.testCustomProvider(baseUrl.trim(), apiKey.trim());
      setStatus({ ok: res.ok, text: res.message });
      if (res.ok) applyModels(res.models);
    } catch (e) {
      setStatus({ ok: false, text: e instanceof Error ? e.message : 'Connection test failed.' });
    } finally {
      setBusy(null);
    }
  };

  const fetchModels = async () => {
    setBusy('fetch');
    setStatus(null);
    try {
      const list = await api.fetchCustomModels(baseUrl.trim(), apiKey.trim());
      applyModels(list);
      setStatus({ ok: true, text: `Fetched ${list.length} model${list.length === 1 ? '' : 's'} — pick one below.` });
    } catch (e) {
      setStatus({ ok: false, text: e instanceof Error ? e.message : 'Could not fetch models.' });
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    setBusy('save');
    setStatus(null);
    try {
      const next = await api.saveCustomProvider({
        name: name.trim(),
        baseUrl: baseUrl.trim(),
        apiKey: apiKey.trim(),
        model: model.trim(),
      });
      applySettings(next);
      setApiKey('');
      toast(`${name.trim()} is ready — ${model.trim()}`);
      onSaved?.();
    } catch (e) {
      setStatus({ ok: false, text: e instanceof Error ? e.message : 'Could not save the custom provider.' });
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    setBusy('remove');
    try {
      applySettings(await api.removeCustomProvider());
      setName('');
      setBaseUrl('');
      setApiKey('');
      setModels([]);
      setModel('');
      setStatus(null);
      toast('Custom provider removed');
      onSaved?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Could not remove the custom provider', 'err');
    } finally {
      setBusy(null);
    }
  };

  const field = (label: string, node: React.ReactNode) => (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: 1, minWidth: 200 }}>
      <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-2)' }}>{label}</span>
      {node}
    </label>
  );

  return (
    <div className="sy-custom-form">
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        {field(
          'Name',
          <input
            className="input"
            autoComplete="off"
            spellCheck={false}
            placeholder="e.g. FreeLLMAPI"
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-label="Custom provider name"
          />,
        )}
        {field(
          'Base URL',
          <input
            className="input"
            autoComplete="off"
            spellCheck={false}
            placeholder="http://localhost:3000/v1"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            aria-label="Custom provider base URL"
          />,
        )}
        {field(
          'API key',
          <input
            className="input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={settings?.hasCustomKey ? 'Saved — leave blank to keep it' : 'Paste your API key'}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            aria-label="Custom provider API key"
          />,
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn small" onClick={() => void test()} disabled={!canProbe}>
          {busy === 'test' ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <Icon name="check" />}
          Test
        </button>
        <button type="button" className="btn small" onClick={() => void fetchModels()} disabled={!canProbe}>
          {busy === 'fetch' ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <Icon name="down" />}
          Fetch Models
        </button>
        {status && (
          <span
            role="status"
            style={{ fontSize: 13, color: status.ok ? 'var(--ink-2)' : '#c22744', display: 'inline-flex', gap: 6, alignItems: 'center' }}
          >
            <Icon name={status.ok ? 'check' : 'warning'} />
            {status.text}
          </span>
        )}
      </div>

      {models.length > 0 &&
        field(
          'Model',
          <select className="input" value={model} onChange={(e) => setModel(e.target.value)} aria-label="Custom provider model">
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>,
        )}
      {models.length === 0 &&
        field(
          'Model',
          <input
            className="input"
            autoComplete="off"
            spellCheck={false}
            placeholder="Fetch models, or type a model name"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            aria-label="Custom provider model"
          />,
        )}

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button type="button" className="btn primary" onClick={() => void save()} disabled={!canSave}>
          {busy === 'save' ? <span className="spinner on-ink" /> : <Icon name="spark" />}
          Save and Use
        </button>
        {saved && (
          <button type="button" className="btn small ghost danger" onClick={() => void remove()} disabled={busy !== null}>
            {busy === 'remove' ? <span className="spinner" style={{ width: 14, height: 14 }} /> : <Icon name="trash" />}
            Remove
          </button>
        )}
        <span className="sy-privacy">
          <Icon name="shield" />
          The key is stored securely on this computer and only sent to your provider.
        </span>
      </div>
    </div>
  );
}

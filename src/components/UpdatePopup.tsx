import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { BrandMark } from './Icon';

type Phase = 'available' | 'downloading' | 'downloaded' | 'error';

/** Update popup: shown once per new version found on GitHub releases. Update downloads, then installs. */
export function UpdatePopup() {
  const [version, setVersion] = useState<string | null>(null);
  const [kind, setKind] = useState<'auto' | 'deb'>('auto');
  const [phase, setPhase] = useState<Phase>('available');
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState('');
  const shownFor = useRef<string | null>(null);

  useEffect(() => {
    return api.onUpdate((e) => {
      if (e.type === 'available') {
        if (shownFor.current === e.version) return; // don't nag repeatedly
        shownFor.current = e.version;
        setVersion(e.version);
        setKind(e.kind);
        setPhase('available');
        setPercent(0);
      } else if (e.type === 'progress') {
        setPhase('downloading');
        setPercent(e.percent);
      } else if (e.type === 'downloaded') {
        setPhase('downloaded');
        setPercent(100);
      } else if (e.type === 'error') {
        setPhase('error');
        setError(e.message);
      }
    });
  }, []);

  if (!version) return null;

  const update = async () => {
    setPhase('downloading');
    setPercent(0);
    try {
      await api.downloadUpdate();
    } catch (e) {
      setPhase('error');
      setError(e instanceof Error ? e.message : 'Update download failed');
    }
  };

  const install = async () => {
    try {
      await api.installUpdate();
      if (kind === 'deb') setVersion(null); // system installer takes over
    } catch (e) {
      setPhase('error');
      setError(e instanceof Error ? e.message : 'Could not install the update');
    }
  };

  return (
    <div className="update-backdrop" role="dialog" aria-modal="true" aria-label="Update available">
      <div className="update-card rise">
        <BrandMark size={56} />
        <h3>Update available</h3>
        <p>
          Tufan Cleaner {version} is ready. {kind === 'deb'
            ? 'Update downloads the new package and opens it with your system installer.'
            : 'Update downloads and installs it for you.'}
        </p>
        {phase === 'downloading' && (
          <div className="update-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${percent}%` }} />
          </div>
        )}
        {phase === 'error' && <p className="update-error">{error}</p>}
        <div className="update-actions">
          {phase === 'available' || phase === 'error' ? (
            <>
              <button type="button" className="btn ghost" onClick={() => setVersion(null)}>
                Later
              </button>
              <button type="button" className="btn primary" onClick={() => void update()}>
                Update
              </button>
            </>
          ) : phase === 'downloading' ? (
            <span className="update-note">Downloading… {percent}%</span>
          ) : (
            <>
              <button type="button" className="btn ghost" onClick={() => setVersion(null)}>
                Later
              </button>
              <button type="button" className="btn primary" onClick={() => void install()}>
                {kind === 'deb' ? 'Open installer' : 'Restart and install'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

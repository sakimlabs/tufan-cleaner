import { app, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import type { UpdateCheckResult, UpdateEvent } from '../../shared/types';
import { isNewerVersion, parseGithubRelease } from './updateCore';

// Updates come from Sakim's GitHub releases: github.com/sakimlabs/tufan-cleaner
// Windows (NSIS) and Linux AppImage auto-update through electron-updater, which reads
// latest.yml / latest-linux.yml from the release. A .deb install cannot replace itself,
// so there we check the GitHub API, download the new .deb, and open it with the system
// package installer for the user to confirm.
const RELEASES_API = 'https://api.github.com/repos/sakimlabs/tufan-cleaner/releases/latest';

type Emit = (e: UpdateEvent) => void;
let emit: Emit = () => undefined;
let wired = false;
let availableVersion: string | null = null;
let downloadedDeb: string | null = null;
let debDownloadUrl: string | null = null;
let downloading = false;

const isDebInstall = () => process.platform === 'linux' && !process.env.APPIMAGE;

function wireAutoUpdater() {
  if (wired) return;
  wired = true;
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-available', (info) => {
    availableVersion = info.version;
    emit({ type: 'available', version: info.version, kind: 'auto' });
  });
  autoUpdater.on('download-progress', (p) => emit({ type: 'progress', percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => emit({ type: 'downloaded', version: info.version, kind: 'auto' }));
  autoUpdater.on('error', (err) => {
    // Background checks stay silent; the renderer only surfaces errors after the user clicks Update.
    if (downloading) emit({ type: 'error', message: err instanceof Error ? err.message : 'Update failed' });
    downloading = false;
  });
}

async function checkDeb(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  const res = await fetch(RELEASES_API, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Tufan-Cleaner' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return { available: false, currentVersion }; // no release yet / rate limited: stay silent
  const rel = parseGithubRelease(await res.json());
  if (!rel || !isNewerVersion(rel.version, currentVersion)) return { available: false, currentVersion };
  availableVersion = rel.version;
  debDownloadUrl = rel.debUrl;
  emit({ type: 'available', version: rel.version, kind: 'deb' });
  return { available: true, currentVersion, latestVersion: rel.version, kind: 'deb' };
}

export async function checkForUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  if (!app.isPackaged) return { available: false, currentVersion, message: 'Updates are checked in the installed app.' };
  try {
    if (isDebInstall()) return await checkDeb();
    wireAutoUpdater();
    const result = await autoUpdater.checkForUpdates();
    const latest = result?.updateInfo?.version;
    if (latest && isNewerVersion(latest, currentVersion)) {
      availableVersion = latest;
      return { available: true, currentVersion, latestVersion: latest, kind: 'auto' };
    }
    return { available: false, currentVersion };
  } catch {
    return { available: false, currentVersion }; // offline or no release yet: never nag
  }
}

async function downloadDeb(): Promise<void> {
  if (!debDownloadUrl) {
    const check = await checkDeb();
    if (!check.available || !debDownloadUrl) throw new Error('No .deb download was found in the latest release.');
  }
  const dir = path.join(app.getPath('userData'), 'updates');
  await fs.promises.mkdir(dir, { recursive: true });
  const file = path.join(dir, `Tufan-Cleaner-${availableVersion ?? 'update'}_amd64.deb`);
  const res = await fetch(debDownloadUrl, { headers: { 'User-Agent': 'Tufan-Cleaner' } });
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}).`);
  const total = Number(res.headers.get('content-length') ?? 0);
  let received = 0;
  const body = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
  body.on('data', (chunk: Buffer) => {
    received += chunk.length;
    if (total > 0) emit({ type: 'progress', percent: Math.min(100, Math.round((received / total) * 100)) });
  });
  await pipeline(body, fs.createWriteStream(file));
  downloadedDeb = file;
  emit({ type: 'downloaded', version: availableVersion ?? '', kind: 'deb' });
}

export async function downloadUpdate(): Promise<void> {
  if (downloading) return;
  downloading = true;
  try {
    if (isDebInstall()) await downloadDeb();
    else {
      wireAutoUpdater();
      await autoUpdater.downloadUpdate();
    }
  } catch (e) {
    emit({ type: 'error', message: e instanceof Error ? e.message : 'Update download failed' });
    throw e;
  } finally {
    downloading = false;
  }
}

export async function installUpdate(): Promise<void> {
  if (isDebInstall()) {
    // Hand the package to the system installer (Software Center / gdebi); the user confirms there.
    if (downloadedDeb) {
      const err = await shell.openPath(downloadedDeb);
      if (err) shell.showItemInFolder(downloadedDeb);
    }
    return;
  }
  autoUpdater.quitAndInstall(false, true);
}

/** Check once shortly after launch; the renderer shows the popup when one is available. */
export function startUpdateChecks(onEvent: Emit) {
  emit = onEvent;
  if (!app.isPackaged) return;
  setTimeout(() => {
    void checkForUpdates();
  }, 5_000);
}

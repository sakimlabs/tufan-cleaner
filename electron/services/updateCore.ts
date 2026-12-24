// Pure update-check logic (no Electron imports, so it can be unit-tested headlessly).

/** "v1.1.5" / "1.1.5-beta.1" -> [1,1,5]; null when it is not a version. */
export function parseVersion(raw: string): [number, number, number] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(raw.trim());
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

/** -1 / 0 / 1, or null when either side is not a version. */
export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

export function isNewerVersion(latest: string, current: string): boolean {
  const cmp = compareVersions(latest, current);
  return cmp !== null && cmp > 0;
}

export interface GithubRelease {
  tag_name?: unknown;
  draft?: unknown;
  prerelease?: unknown;
  assets?: unknown;
}

/** From a GitHub "latest release" payload: the version and the .deb asset URL, when present. */
export function parseGithubRelease(raw: unknown): { version: string; debUrl: string | null; htmlUrl: string | null } | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const rel = raw as GithubRelease & { html_url?: unknown };
  if (rel.draft === true || rel.prerelease === true) return null;
  const tag = typeof rel.tag_name === 'string' ? rel.tag_name : '';
  if (!parseVersion(tag)) return null;
  let debUrl: string | null = null;
  if (Array.isArray(rel.assets)) {
    for (const asset of rel.assets) {
      if (typeof asset !== 'object' || asset === null) continue;
      const a = asset as { name?: unknown; browser_download_url?: unknown };
      if (typeof a.name === 'string' && a.name.toLowerCase().endsWith('.deb') && typeof a.browser_download_url === 'string') {
        debUrl = a.browser_download_url;
        break;
      }
    }
  }
  return {
    version: tag.replace(/^v/, ''),
    debUrl,
    htmlUrl: typeof rel.html_url === 'string' ? rel.html_url : null,
  };
}

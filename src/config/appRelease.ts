export interface AndroidReleaseInfo {
  tagName: string;
  version: string;
  name: string;
  notes: string;
  publishedAt: string;
  htmlUrl: string;
  apkDownloadUrl: string;
  apkFileName: string;
  apkSizeBytes: number | null;
}

const rawRepo =
  (import.meta.env.VITE_GITHUB_REPO as string | undefined) ??
  'zayaanapps/siaamstore';
const rawApkUrl =
  (import.meta.env.VITE_ANDROID_APK_URL as string | undefined) ?? '';

export const GITHUB_REPO = (
  rawRepo.trim() || 'zayaanapps/siaamstore'
)
  .replace(/^https?:\/\/github\.com\//i, '')
  .replace(/\/+$/, '');

export const IS_RELEASE_REPO_CONFIGURED = Boolean(GITHUB_REPO || rawApkUrl.trim());

export const GITHUB_RELEASES_PAGE_URL = GITHUB_REPO
  ? `https://github.com/${GITHUB_REPO}/releases/latest`
  : '';

export const GITHUB_RELEASES_API_URL = GITHUB_REPO
  ? `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`
  : '';

export const DEFAULT_APK_DOWNLOAD_URL =
  rawApkUrl.trim() ||
  (GITHUB_REPO
    ? `https://github.com/${GITHUB_REPO}/releases/latest/download/app-release.apk`
    : '');

interface GitHubAsset {
  name?: string;
  browser_download_url?: string;
  size?: number;
}

interface GitHubReleaseResponse {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  html_url?: string;
  assets?: GitHubAsset[];
}

export async function fetchLatestAndroidRelease(): Promise<AndroidReleaseInfo> {
  if (!GITHUB_RELEASES_API_URL) {
    throw new Error('RELEASE_REPO_NOT_CONFIGURED');
  }

  const response = await fetch(GITHUB_RELEASES_API_URL, {
    headers: {
      Accept: 'application/vnd.github+json',
    },
    cache: 'no-store',
  });

  if (!response.ok) {
    if (response.status === 404) {
      throw new Error('NO_RELEASE_FOUND');
    }
    throw new Error(`HTTP_${response.status}`);
  }

  const data = (await response.json()) as GitHubReleaseResponse;
  const tagName = (data.tag_name || '').trim();
  const version = tagName.replace(/^v/i, '');
  const assets = Array.isArray(data.assets) ? data.assets : [];

  const apkAsset =
    assets.find((a) => (a.name || '').toLowerCase() === 'app-release.apk') ||
    assets.find((a) => (a.name || '').toLowerCase().endsWith('.apk')) ||
    null;

  return {
    tagName: tagName || 'latest',
    version: version || tagName || '0.0.0',
    name: (data.name || tagName || 'Siaam Store Android').trim(),
    notes: (data.body || '').trim(),
    publishedAt: data.published_at || '',
    htmlUrl: data.html_url || GITHUB_RELEASES_PAGE_URL,
    apkDownloadUrl: apkAsset?.browser_download_url || DEFAULT_APK_DOWNLOAD_URL,
    apkFileName: apkAsset?.name || 'app-release.apk',
    apkSizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : null,
  };
}

export function formatApkSizeMb(bytes: number | null): string | null {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return null;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

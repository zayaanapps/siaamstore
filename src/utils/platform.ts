interface SiaamStoreAndroidBridge {
  getAppVersionName?: () => string;
  getAppVersionCode?: () => number;
  openExternalUrl?: (url: string) => void;
  hasNotificationPermission?: () => boolean;
  requestNotificationPermission?: () => void;
  showNotification?: (title: string, message: string, channel: string) => void;
  showUpdateNotification?: (
    title: string,
    message: string,
    downloadUrl: string
  ) => void;
  startGoogleSignIn?: () => boolean;
}

declare global {
  interface Window {
    SiaamStoreAndroid?: SiaamStoreAndroidBridge;
    __siaamCompleteApkGoogleAuth?: (idToken: string, accessToken: string) => void;
    __siaamCancelApkGoogleAuth?: (reason?: string) => void;
    __siaamPendingApkGoogleAuth?: { idToken: string; accessToken: string } | null;
  }
}

function getUserAgent(): string {
  if (typeof navigator === 'undefined') return '';
  return navigator.userAgent || '';
}

export function isAndroidDevice(): boolean {
  return /android/i.test(getUserAgent());
}

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = getUserAgent().toLowerCase();
  const isIPadOS =
    navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  return /iphone|ipad|ipod/.test(ua) || isIPadOS;
}

export function isInsideAndroidApk(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.SiaamStoreAndroid) return true;
  return /SiaamStoreAPK\//i.test(getUserAgent());
}

export function getInstalledApkVersion(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const bridged = window.SiaamStoreAndroid?.getAppVersionName?.();
    if (bridged && bridged.trim()) {
      return bridged.trim().replace(/^v/i, '');
    }
  } catch {
    // Ignore bridge invocation errors
  }
  const match = getUserAgent().match(/SiaamStoreAPK\/([0-9][0-9A-Za-z.-]*)/i);
  return match?.[1] ? match[1].replace(/^v/i, '') : null;
}

export function getInstalledApkVersionCode(): number | null {
  if (typeof window === 'undefined') return null;
  try {
    const code = window.SiaamStoreAndroid?.getAppVersionCode?.();
    return typeof code === 'number' && Number.isFinite(code) ? code : null;
  } catch {
    return null;
  }
}

export function openExternalUrl(url: string): void {
  if (typeof window === 'undefined' || !url) return;
  try {
    if (window.SiaamStoreAndroid?.openExternalUrl) {
      window.SiaamStoreAndroid.openExternalUrl(url);
      return;
    }
  } catch {
    // Fallback to standard anchor navigation below
  }
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function hasNativeApkGoogleSignIn(): boolean {
  if (typeof window === 'undefined' || !isInsideAndroidApk()) return false;
  return typeof window.SiaamStoreAndroid?.startGoogleSignIn === 'function';
}

export function startNativeApkGoogleSignIn(): boolean {
  if (typeof window === 'undefined' || !isInsideAndroidApk()) return false;
  try {
    return Boolean(window.SiaamStoreAndroid?.startGoogleSignIn?.());
  } catch {
    return false;
  }
}

export function hasAndroidNotificationPermission(): boolean {
  if (typeof window === 'undefined' || !isInsideAndroidApk()) return true;
  try {
    return window.SiaamStoreAndroid?.hasNotificationPermission?.() ?? true;
  } catch {
    return true;
  }
}

export function requestAndroidNotificationPermission(): void {
  if (typeof window === 'undefined' || !isInsideAndroidApk()) return;
  try {
    window.SiaamStoreAndroid?.requestNotificationPermission?.();
  } catch {
    // Ignore bridge errors
  }
}

export function notifyAndroidApk(
  title: string,
  message: string,
  channel: 'alerts' | 'updates' | 'downloads' = 'alerts'
): void {
  if (typeof window === 'undefined' || !isInsideAndroidApk()) return;
  try {
    window.SiaamStoreAndroid?.showNotification?.(title, message, channel);
  } catch {
    // Ignore bridge errors
  }
}

export function notifyAndroidApkUpdate(
  title: string,
  message: string,
  downloadUrl: string
): void {
  if (typeof window === 'undefined' || !isInsideAndroidApk()) return;
  try {
    window.SiaamStoreAndroid?.showUpdateNotification?.(
      title,
      message,
      downloadUrl
    );
  } catch {
    // Ignore bridge errors
  }
}

/**
 * Returns >0 if versionA > versionB, <0 if versionA < versionB, 0 if equal.
 */
export function compareVersions(versionA: string, versionB: string): number {
  const clean = (v: string) =>
    v
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((part) => parseInt(part, 10) || 0);

  const a = clean(versionA);
  const b = clean(versionB);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const numA = a[i] ?? 0;
    const numB = b[i] ?? 0;
    if (numA > numB) return 1;
    if (numA < numB) return -1;
  }
  return 0;
}

export async function unregisterAndroidServiceWorkers(): Promise<void> {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
  if (!isAndroidDevice() && !isInsideAndroidApk()) return;

  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    }
    if ('caches' in window) {
      const cacheNames = await caches.keys();
      await Promise.all(cacheNames.map((name) => caches.delete(name)));
    }
  } catch {
    // Best effort cleanup; never block app startup
  }
}

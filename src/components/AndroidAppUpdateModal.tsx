import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  Smartphone,
  AlertCircle,
  Bell,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { AppLanguage, toBengaliDigits } from '../types/dokan';
import { APP_VERSION_NAME } from '../i18n/strings';
import {
  AndroidReleaseInfo,
  DEFAULT_APK_DOWNLOAD_URL,
  GITHUB_REPO,
  GITHUB_RELEASES_PAGE_URL,
  IS_RELEASE_REPO_CONFIGURED,
  fetchLatestAndroidRelease,
  formatApkSizeMb,
} from '../config/appRelease';
import {
  compareVersions,
  getInstalledApkVersion,
  hasAndroidNotificationPermission,
  isInsideAndroidApk,
  notifyAndroidApkUpdate,
  openExternalUrl,
  requestAndroidNotificationPermission,
} from '../utils/platform';

interface AndroidAppUpdateModalProps {
  isOpen: boolean;
  onClose: () => void;
  language: AppLanguage;
}

type CheckState = 'idle' | 'checking' | 'ready' | 'error';

export const AndroidAppUpdateModal: React.FC<AndroidAppUpdateModalProps> = ({
  isOpen,
  onClose,
  language,
}) => {
  const isBengali = language === AppLanguage.BENGALI;
  const inApk = isInsideAndroidApk();
  const currentVersion = getInstalledApkVersion() || APP_VERSION_NAME;

  const [state, setState] = useState<CheckState>('idle');
  const [release, setRelease] = useState<AndroidReleaseInfo | null>(null);
  const [errorCode, setErrorCode] = useState<string>('');

  const [hasNotifPerm, setHasNotifPerm] = useState<boolean>(() =>
    hasAndroidNotificationPermission()
  );

  const runCheck = useCallback(async () => {
    if (!GITHUB_REPO) {
      if (DEFAULT_APK_DOWNLOAD_URL && !inApk) {
        setState('idle');
        return;
      }
      setState('error');
      setErrorCode('RELEASE_REPO_NOT_CONFIGURED');
      return;
    }

    setState('checking');
    setErrorCode('');
    try {
      const info = await fetchLatestAndroidRelease();
      setRelease(info);
      setState('ready');
      if (inApk && compareVersions(info.version, currentVersion) > 0) {
        notifyAndroidApkUpdate(
          isBengali
            ? `নতুন আপডেট পাওয়া গেছে (v${info.version})`
            : `Siaam Store Update Available (v${info.version})`,
          isBengali
            ? 'নতুন Android APK সংস্করণ ডাউনলোড করতে ট্যাপ করুন।'
            : 'Tap to download and install the latest Android APK.',
          info.apkDownloadUrl
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'UNKNOWN';
      setErrorCode(message);
      setState('error');
    }
  }, [inApk, currentVersion, isBengali]);

  useEffect(() => {
    if (isOpen && inApk) {
      setHasNotifPerm(hasAndroidNotificationPermission());
    }
  }, [isOpen, inApk]);

  useEffect(() => {
    if (!isOpen) return;
    if (GITHUB_REPO) {
      void runCheck();
    } else if (inApk) {
      setState('error');
      setErrorCode('RELEASE_REPO_NOT_CONFIGURED');
    } else {
      setState('idle');
      setErrorCode('');
    }
  }, [isOpen, inApk, runCheck]);

  const hasNewerUpdate = Boolean(
    release && compareVersions(release.version, currentVersion) > 0
  );
  const apkUrl = release?.apkDownloadUrl || DEFAULT_APK_DOWNLOAD_URL;
  const sizeLabel = formatApkSizeMb(release?.apkSizeBytes ?? null);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.13 }}
          className="fixed inset-0 z-[100] h-[100dvh] w-screen bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-hidden"
          onClick={onClose}
          role="dialog"
          aria-modal="true"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 4 }}
            transition={{ duration: 0.14, ease: [0.16, 1, 0.3, 1] }}
            className="w-full max-w-sm max-h-[calc(100dvh-32px)] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-[#CBEAD9] dark:border-slate-700 p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-[#E8F8F0] dark:bg-emerald-950/60 border border-[#CBEAD9] dark:border-emerald-800 text-[#00965E] dark:text-emerald-400 flex items-center justify-center shrink-0">
                  {inApk ? (
                    <RefreshCw className="w-5 h-5" />
                  ) : (
                    <Smartphone className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-black text-slate-900 dark:text-white leading-tight">
                    {inApk
                      ? isBengali
                        ? 'অ্যাপ আপডেট চেক করুন'
                        : 'Check for Update'
                      : isBengali
                      ? 'অ্যান্ড্রয়েড অ্যাপ ডাউনলোড'
                      : 'Download Android App'}
                  </h3>
                  <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 truncate">
                    {inApk
                      ? isBengali
                        ? `বর্তমান APK: v${toBengaliDigits(currentVersion, language)}`
                        : `Installed APK: v${currentVersion}`
                      : isBengali
                      ? 'GitHub Release (WebView APK)'
                      : 'GitHub Release (WebView APK)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Body Status */}
            {state === 'checking' && (
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 flex items-center gap-3 text-xs font-bold text-slate-700 dark:text-slate-200">
                <RefreshCw className="w-4 h-4 text-[#00965E] animate-spin shrink-0" />
                <span>
                  {isBengali
                    ? 'সর্বশেষ ভার্সন যাচাই করা হচ্ছে...'
                    : 'Checking latest release on GitHub...'}
                </span>
              </div>
            )}

            {state === 'ready' && release && (
              <div
                className={`p-4 rounded-2xl border space-y-2 ${
                  inApk && !hasNewerUpdate
                    ? 'bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-[#CBEAD9] dark:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                    {inApk && !hasNewerUpdate ? (
                      <CheckCircle2 className="w-4 h-4 text-[#00965E] shrink-0" />
                    ) : (
                      <Download className="w-4 h-4 text-[#00965E] shrink-0" />
                    )}
                    <span>
                      {inApk
                        ? hasNewerUpdate
                          ? isBengali
                            ? 'নতুন আপডেট পাওয়া গেছে!'
                            : 'New update available!'
                          : isBengali
                          ? 'আপনি সর্বশেষ ভার্সন ব্যবহার করছেন'
                          : 'You are up to date'
                        : isBengali
                        ? `সর্বশেষ ভার্সন: v${toBengaliDigits(release.version, language)}`
                        : `Latest version: v${release.version}`}
                    </span>
                  </span>
                  {sizeLabel && (
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                      {sizeLabel}
                    </span>
                  )}
                </div>

                {inApk && hasNewerUpdate && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                    v{currentVersion} → <strong>v{release.version}</strong>
                  </p>
                )}

                {release.notes && (
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line max-h-28 overflow-y-auto pt-1 border-t border-slate-200/70 dark:border-slate-700">
                    {release.notes}
                  </p>
                )}
              </div>
            )}

            {state === 'error' && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 space-y-1.5 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-center gap-2 font-extrabold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {errorCode === 'RELEASE_REPO_NOT_CONFIGURED'
                      ? isBengali
                        ? 'GitHub রিপোজিটরি এখনো সেট করা হয়নি'
                        : 'GitHub repository not configured yet'
                      : errorCode === 'NO_RELEASE_FOUND'
                      ? isBengali
                        ? 'কোনো APK রিলিজ পাওয়া যায়নি'
                        : 'No published APK release found yet'
                      : isBengali
                      ? 'আপডেট চেক করা যায়নি'
                      : 'Could not check for updates'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed opacity-90">
                  {errorCode === 'RELEASE_REPO_NOT_CONFIGURED'
                    ? isBengali
                      ? 'বিল্ড করার আগে VITE_GITHUB_REPO (যেমন: username/repo) সেট করে GitHub-এ রিলিজ প্রকাশ করুন।'
                      : 'Set VITE_GITHUB_REPO (e.g. username/repo) in your environment and publish a GitHub Release with app-release.apk.'
                    : errorCode === 'NO_RELEASE_FOUND'
                    ? isBengali
                      ? 'GitHub Actions রান করে app-release.apk সহ একটি রিলিজ তৈরি করুন।'
                      : 'Run the Release Android APK GitHub Action or push a version tag (e.g. v6.0.0).'
                    : isBengali
                    ? 'ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।'
                    : 'Please check your internet connection and try again.'}
                </p>
              </div>
            )}

            {state === 'idle' && !inApk && !IS_RELEASE_REPO_CONFIGURED && (
              <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 space-y-1.5 text-xs text-amber-900 dark:text-amber-200">
                <div className="flex items-center gap-2 font-extrabold">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>
                    {isBengali
                      ? 'ডাউনলোড লিংক এখনো কনফিগার করা হয়নি'
                      : 'Download link not configured yet'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed opacity-90">
                  {isBengali
                    ? 'আপনার GitHub রিপোজিটরি সেট করতে VITE_GITHUB_REPO (যেমন: username/siaam-store) বা VITE_ANDROID_APK_URL যোগ করুন।'
                    : 'Add VITE_GITHUB_REPO (e.g. username/siaam-store) or VITE_ANDROID_APK_URL in your environment to enable direct APK download.'}
                </p>
              </div>
            )}

            {inApk && !hasNotifPerm && (
              <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-amber-900 dark:text-amber-200 min-w-0">
                  <Bell className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span className="font-bold leading-snug">
                    {isBengali
                      ? 'আপডেট ও স্টক অ্যালার্ট পেতে নোটিফিকেশন চালু করুন'
                      : 'Enable notifications for updates & stock alerts'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    requestAndroidNotificationPermission();
                    setTimeout(() => {
                      setHasNotifPerm(hasAndroidNotificationPermission());
                    }, 800);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-extrabold shrink-0 cursor-pointer transition"
                >
                  {isBengali ? 'চালু করুন' : 'Allow'}
                </button>
              </div>
            )}

            {/* Actions */}
            <div className="flex flex-col gap-2 pt-1">
              {/* Outside APK: show Download APK */}
              {!inApk && apkUrl && (
                <button
                  type="button"
                  onClick={() => openExternalUrl(apkUrl)}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#00965E] hover:bg-[#057A50] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer transition"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {release?.apkFileName
                      ? isBengali
                        ? `ডাউনলোড করুন (${release.apkFileName})`
                        : `Download ${release.apkFileName}`
                      : isBengali
                      ? 'APK ডাউনলোড করুন'
                      : 'Download APK (app-release.apk)'}
                  </span>
                </button>
              )}

              {/* Inside APK: ONLY show download button when a newer update exists */}
              {inApk && state === 'ready' && hasNewerUpdate && apkUrl && (
                <button
                  type="button"
                  onClick={() => openExternalUrl(apkUrl)}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#00965E] hover:bg-[#057A50] text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 shadow-sm cursor-pointer transition"
                >
                  <Download className="w-4 h-4" />
                  <span>
                    {isBengali
                      ? `আপডেট ডাউনলোড করুন (v${toBengaliDigits(release!.version, language)})`
                      : `Update Now (v${release!.version})`}
                  </span>
                </button>
              )}

              {/* Check / Re-check button when inside APK (or when repo configured) */}
              {(inApk || Boolean(GITHUB_REPO)) && (
                <button
                  type="button"
                  disabled={state === 'checking'}
                  onClick={() => void runCheck()}
                  className={`w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer transition disabled:opacity-60 ${
                    inApk && !hasNewerUpdate
                      ? 'bg-[#00965E] hover:bg-[#057A50] text-white'
                      : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      state === 'checking' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>
                    {isBengali ? 'পুনরায় আপডেট চেক করুন' : 'Check Again'}
                  </span>
                </button>
              )}

              {/* Optional GitHub Releases link outside APK */}
              {!inApk && (release?.htmlUrl || GITHUB_RELEASES_PAGE_URL) && (
                <button
                  type="button"
                  onClick={() =>
                    openExternalUrl(
                      release?.htmlUrl || GITHUB_RELEASES_PAGE_URL
                    )
                  }
                  className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#00965E]" />
                  <span>
                    {isBengali ? 'GitHub রিলিজ পেজ দেখুন' : 'View on GitHub Releases'}
                  </span>
                </button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};

import { useEffect, useState } from 'react';
import {
  isAndroidDevice,
  isInsideAndroidApk,
  isIOSDevice,
} from '../utils/platform';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isInApk, setIsInApk] = useState(false);

  useEffect(() => {
    const android = isAndroidDevice();
    const inApk = isInsideAndroidApk();
    setIsAndroid(android);
    setIsInApk(inApk);

    const isStandalone =
      inApk ||
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone ===
        true;
    setIsInstalled(isStandalone);

    setIsIOS(isIOSDevice());

    const handleBeforeInstallPrompt = (e: Event) => {
      // No PWA install prompt on Android — users install the native WebView APK instead
      e.preventDefault();
      if (android || inApk) {
        setDeferredPrompt(null);
        return;
      }
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener(
        'beforeinstallprompt',
        handleBeforeInstallPrompt
      );
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (isAndroid || isInApk || !deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: !isAndroid && !isInApk && Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    isInApk,
    install,
  };
}

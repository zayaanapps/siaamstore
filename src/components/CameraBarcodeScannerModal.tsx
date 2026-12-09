import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BarcodeFormat,
  BrowserMultiFormatReader,
  DecodeHintType,
} from '@zxing/library';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Flashlight,
  FlashlightOff,
  Keyboard,
  RefreshCw,
  ScanBarcode,
  ShoppingCart,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  formatMoney,
  toBengaliDigits,
} from '../types/dokan';

export interface ScanResultFeedback {
  status: 'added' | 'out_of_stock' | 'max_stock' | 'not_found';
  barcode: string;
  productName?: string;
  sellPrice?: number;
  unit?: string;
}

interface RecentScanEntry extends ScanResultFeedback {
  id: number;
  timeStr: string;
}

interface CameraBarcodeScannerModalProps {
  isOpen: boolean;
  language: AppLanguage;
  cartCount: number;
  cartTotal: number;
  onScanCode: (code: string) => ScanResultFeedback;
  onClose: () => void;
  onOpenCart?: () => void;
}

function playScannerBeep(success: boolean, muted: boolean): void {
  if (muted) return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = success ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(success ? 1040 : 280, ctx.currentTime);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (success ? 0.11 : 0.22));
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.12 : 0.23));
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 320);
  } catch {
    // Audio feedback is optional
  }
}

export const CameraBarcodeScannerModal: React.FC<
  CameraBarcodeScannerModalProps
> = ({
  isOpen,
  language,
  cartCount,
  cartTotal,
  onScanCode,
  onClose,
  onOpenCart,
}) => {
  const isBengali = language === AppLanguage.BENGALI;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onScanCodeRef = useRef(onScanCode);
  onScanCodeRef.current = onScanCode;

  const lastScanRef = useRef<{ code: string; at: number }>({
    code: '',
    at: 0,
  });

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(
    'environment'
  );
  const [cameraState, setCameraState] = useState<
    'starting' | 'active' | 'error'
  >('starting');
  const [errorText, setErrorText] = useState<string>('');
  const [hasTorch, setHasTorch] = useState<boolean>(false);
  const [torchOn, setTorchOn] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;

  const [sessionScanCount, setSessionScanCount] = useState<number>(0);
  const [lastFeedback, setLastFeedback] = useState<ScanResultFeedback | null>(
    null
  );
  const [recentScans, setRecentScans] = useState<RecentScanEntry[]>([]);
  const [manualCode, setManualCode] = useState<string>('');
  const [restartToken, setRestartToken] = useState<number>(0);

  const stopCameraResources = useCallback(() => {
    try {
      if (readerRef.current) {
        readerRef.current.reset();
        readerRef.current = null;
      }
    } catch {
      // ignore reader reset error
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }

    if (videoRef.current) {
      try {
        videoRef.current.pause();
        videoRef.current.srcObject = null;
      } catch {
        // ignore
      }
    }

    setHasTorch(false);
    setTorchOn(false);
  }, []);

  const handleTurnOffCamera = useCallback(() => {
    stopCameraResources();
    onClose();
  }, [stopCameraResources, onClose]);

  const processScannedText = useCallback((rawText: string) => {
    const cleaned = (rawText || '').trim();
    if (!cleaned) return;

    const now = Date.now();
    // Prevent accidental multi-add of the exact same sticker while holding in frame
    if (
      lastScanRef.current.code === cleaned.toLowerCase() &&
      now - lastScanRef.current.at < 1650
    ) {
      return;
    }

    lastScanRef.current = { code: cleaned.toLowerCase(), at: now };
    const result = onScanCodeRef.current(cleaned);
    setLastFeedback(result);

    const isSuccess = result.status === 'added';
    playScannerBeep(isSuccess, isMutedRef.current);

    if (isSuccess && typeof navigator !== 'undefined' && navigator.vibrate) {
      try {
        navigator.vibrate(45);
      } catch {
        // ignore
      }
    }

    if (isSuccess) {
      setSessionScanCount((c) => c + 1);
    }

    setRecentScans((prev) => [
      {
        ...result,
        id: now + Math.random(),
        timeStr: new Date().toLocaleTimeString([], {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      },
      ...prev.slice(0, 3),
    ]);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      stopCameraResources();
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      stopCameraResources();
      setCameraState('starting');
      setErrorText('');

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraState('error');
        setErrorText(
          isBengali
            ? 'এই ব্রাউজার বা ডিভাইসে ক্যামেরা অ্যাক্সেস সমর্থিত নয়। অনুগ্রহ করে নিচে বারকোড লিখুন।'
            : 'Camera access is not supported on this browser/device. Please type the barcode below.'
        );
        return;
      }

      try {
        let stream: MediaStream | null = null;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              facingMode: { ideal: facingMode },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            },
            audio: false,
          });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode },
              audio: false,
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              video: true,
              audio: false,
            });
          }
        }

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;

        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack && typeof videoTrack.getCapabilities === 'function') {
          try {
            const caps = videoTrack.getCapabilities() as MediaTrackCapabilities & {
              torch?: boolean;
            };
            if (caps && caps.torch) {
              setHasTorch(true);
            }
          } catch {
            // torch inspection optional
          }
        }

        const videoEl = videoRef.current;
        if (!videoEl) return;

        videoEl.srcObject = stream;
        videoEl.setAttribute('playsinline', 'true');
        videoEl.muted = true;
        try {
          await videoEl.play();
        } catch {
          // decodeFromStream will also trigger play
        }

        const hints = new Map<DecodeHintType, unknown>();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.CODE_128,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.UPC_E,
          BarcodeFormat.CODE_39,
          BarcodeFormat.CODE_93,
          BarcodeFormat.ITF,
          BarcodeFormat.CODABAR,
          BarcodeFormat.QR_CODE,
          BarcodeFormat.DATA_MATRIX,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);

        const reader = new BrowserMultiFormatReader(hints, 220);
        readerRef.current = reader;

        if (!cancelled) {
          setCameraState('active');
        }

        await reader.decodeFromStream(stream, videoEl, (result) => {
          if (cancelled || !result) return;
          const text = result.getText();
          if (text) {
            processScannedText(text);
          }
        });
      } catch (err) {
        if (cancelled) return;
        setCameraState('error');
        const message =
          err instanceof Error ? err.message : 'Camera permission denied';
        const isPermissionErr =
          message.toLowerCase().includes('permission') ||
          message.toLowerCase().includes('denied') ||
          message.toLowerCase().includes('notallowed');
        setErrorText(
          isPermissionErr
            ? isBengali
              ? 'ক্যামেরার অনুমতি পাওয়া যায়নি। ব্রাউজার সেটিংস থেকে ক্যামেরা পারমিশন চালু করে আবার চেষ্টা করুন।'
              : 'Camera permission was denied. Please allow camera access in browser settings and retry.'
            : isBengali
            ? 'ক্যামেরা চালু করা যায়নি। ক্যামেরা অন্য অ্যাপে ব্যবহার হচ্ছে কি না দেখুন বা আবার চেষ্টা করুন।'
            : 'Could not start camera. Make sure no other app is using it and try again.'
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCameraResources();
    };
  }, [
    isOpen,
    facingMode,
    restartToken,
    isBengali,
    processScannedText,
    stopCameraResources,
  ]);

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const nextTorch = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: nextTorch } as MediaTrackConstraintSet],
      });
      setTorchOn(nextTorch);
    } catch {
      setHasTorch(false);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    lastScanRef.current = { code: '', at: 0 };
    processScannedText(manualCode);
    setManualCode('');
  };

  if (!isOpen) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[1300] bg-slate-950/85 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isBengali ? 'বারকোড ক্যামেরা স্ক্যানার' : 'Barcode Camera Scanner'}
    >
      <div className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-[#CBEAD9] dark:border-slate-700 shadow-2xl overflow-hidden flex flex-col max-h-[94dvh]">
        {/* Modal Header */}
        <div className="px-4 py-3 bg-[#064E3B] text-white flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <ScanBarcode className="w-5 h-5 text-[#6EE7B7]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold truncate">
                {isBengali ? 'লাইভ বারকোড স্ক্যানার' : 'Live Barcode Scanner'}
              </h3>
              <p className="text-[11px] text-emerald-100/90 font-medium truncate">
                {isBengali
                  ? 'ক্যামেরা বন্ধ না করা পর্যন্ত একের পর এক পণ্য স্ক্যান করুন'
                  : 'Scans items continuously one by one until camera is turned off'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleTurnOffCamera}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-red-500 hover:bg-red-600 text-white text-xs font-extrabold shadow-xs transition cursor-pointer shrink-0"
          >
            <CameraOff className="w-3.5 h-3.5" />
            <span>{isBengali ? 'ক্যামেরা বন্ধ' : 'Turn Off'}</span>
          </button>
        </div>

        {/* Camera Viewfinder */}
        <div className="relative bg-black aspect-[4/3] sm:aspect-[16/10] w-full overflow-hidden shrink-0">
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="w-full h-full object-cover"
          />

          {/* Scan Reticle Guide */}
          {cameraState === 'active' && (
            <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6">
              <div className="w-full max-w-[290px] h-[136px] relative rounded-2xl border-2 border-emerald-400/80 shadow-[0_0_0_9999px_rgba(2,6,23,0.42)]">
                {/* Corner ticks */}
                <span className="absolute -top-0.5 -left-0.5 w-5 h-5 border-t-4 border-l-4 border-[#34D399] rounded-tl-lg" />
                <span className="absolute -top-0.5 -right-0.5 w-5 h-5 border-t-4 border-r-4 border-[#34D399] rounded-tr-lg" />
                <span className="absolute -bottom-0.5 -left-0.5 w-5 h-5 border-b-4 border-l-4 border-[#34D399] rounded-bl-lg" />
                <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 border-b-4 border-r-4 border-[#34D399] rounded-br-lg" />
                {/* Scanning laser line */}
                <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent shadow-[0_0_10px_#34D399] animate-pulse" />
              </div>
              <span className="mt-3 px-2.5 py-0.5 rounded-full bg-slate-950/75 text-white text-[10.5px] font-bold tracking-wide">
                {isBengali
                  ? 'বারকোডটি ফ্রেমের ভেতর ধরুন'
                  : 'Align barcode inside the frame'}
              </span>
            </div>
          )}

          {/* Top Floating Camera Controls */}
          <div className="absolute top-2.5 inset-x-2.5 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-950/75 border border-white/15 text-white text-[11px] font-bold">
              <span
                className={`w-2 h-2 rounded-full ${
                  cameraState === 'active'
                    ? 'bg-emerald-400 animate-pulse'
                    : cameraState === 'starting'
                    ? 'bg-amber-400 animate-pulse'
                    : 'bg-red-500'
                }`}
              />
              <span>
                {isBengali ? 'স্ক্যান হয়েছে:' : 'Scanned:'}{' '}
                {toBengaliDigits(sessionScanCount, language)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              {hasTorch && (
                <button
                  type="button"
                  onClick={() => void handleToggleTorch()}
                  className={`p-2 rounded-full border backdrop-blur-xs transition cursor-pointer ${
                    torchOn
                      ? 'bg-amber-400 border-amber-300 text-slate-950'
                      : 'bg-slate-950/70 border-white/20 text-white hover:bg-slate-900'
                  }`}
                  title={isBengali ? 'ফ্ল্যাশ লাইট' : 'Toggle Flashlight'}
                >
                  {torchOn ? (
                    <Flashlight className="w-4 h-4" />
                  ) : (
                    <FlashlightOff className="w-4 h-4" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  setFacingMode((prev) =>
                    prev === 'environment' ? 'user' : 'environment'
                  )
                }
                className="p-2 rounded-full bg-slate-950/70 border border-white/20 text-white hover:bg-slate-900 backdrop-blur-xs transition cursor-pointer"
                title={isBengali ? 'ক্যামেরা পরিবর্তন' : 'Switch Camera'}
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setIsMuted((m) => !m)}
                className="p-2 rounded-full bg-slate-950/70 border border-white/20 text-white hover:bg-slate-900 backdrop-blur-xs transition cursor-pointer"
                title={isBengali ? 'শব্দ চালু/বন্ধ' : 'Toggle Beep Sound'}
              >
                {isMuted ? (
                  <VolumeX className="w-4 h-4 text-slate-300" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {/* Starting overlay */}
          {cameraState === 'starting' && (
            <div className="absolute inset-0 bg-slate-950/80 flex flex-col items-center justify-center gap-2 text-white p-4 text-center">
              <Camera className="w-8 h-8 text-emerald-400 animate-pulse" />
              <p className="text-xs font-bold">
                {isBengali ? 'ক্যামেরা চালু হচ্ছে...' : 'Starting camera...'}
              </p>
            </div>
          )}

          {/* Error overlay */}
          {cameraState === 'error' && (
            <div className="absolute inset-0 bg-slate-950/90 flex flex-col items-center justify-center gap-2.5 text-white p-5 text-center">
              <AlertTriangle className="w-8 h-8 text-amber-400" />
              <p className="text-xs font-semibold text-slate-200 max-w-xs leading-relaxed">
                {errorText}
              </p>
              <button
                type="button"
                onClick={() => setRestartToken((t) => t + 1)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#00965E] hover:bg-[#057A50] text-white text-xs font-extrabold cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isBengali ? 'আবার চেষ্টা করুন' : 'Retry Camera'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Live Scan Status & Recent History + Footer Actions */}
        <div className="p-3.5 space-y-2.5 overflow-y-auto">
          {/* Last Scan Feedback Banner */}
          {lastFeedback ? (
            <div
              className={`rounded-xl px-3 py-2 border flex items-center justify-between gap-2 ${
                lastFeedback.status === 'added'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#00965E]/40 text-emerald-900 dark:text-emerald-100'
                  : lastFeedback.status === 'out_of_stock' ||
                    lastFeedback.status === 'max_stock'
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                  : 'bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800 text-red-800 dark:text-red-200'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {lastFeedback.status === 'added' ? (
                  <CheckCircle2 className="w-4 h-4 text-[#00965E] shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-xs font-extrabold truncate">
                    {lastFeedback.status === 'added'
                      ? `${isBengali ? '+১ যোগ হয়েছে:' : '+1 Added:'} ${lastFeedback.productName || ''}`
                      : lastFeedback.status === 'out_of_stock'
                      ? `${lastFeedback.productName || ''} — ${isBengali ? 'স্টক শেষ!' : 'Out of stock!'}`
                      : lastFeedback.status === 'max_stock'
                      ? `${lastFeedback.productName || ''} — ${isBengali ? 'সর্বোচ্চ স্টক কার্টে যোগ হয়েছে' : 'Max available stock in cart'}`
                      : `${isBengali ? 'পণ্য পাওয়া যায়নি:' : 'Product not found:'} ${lastFeedback.barcode}`}
                  </p>
                  <p className="text-[10.5px] font-mono opacity-80 truncate">
                    {lastFeedback.barcode}
                    {lastFeedback.status === 'added' &&
                    typeof lastFeedback.sellPrice === 'number'
                      ? ` • ৳${toBengaliDigits(formatMoney(lastFeedback.sellPrice), language)}/${lastFeedback.unit || 'pcs'}`
                      : ''}
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-[11.5px] font-semibold text-slate-600 dark:text-slate-300 flex items-center gap-2">
              <ScanBarcode className="w-4 h-4 text-[#00965E] shrink-0" />
              <span>
                {isBengali
                  ? 'প্রথম পণ্যের বারকোডের দিকে ক্যামেরা ধরুন — স্বয়ংক্রিয়ভাবে কার্টে যোগ হবে।'
                  : 'Point camera at any product barcode to add it automatically.'}
              </span>
            </div>
          )}

          {/* Recent Scanned Items Strip */}
          {recentScans.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
              {recentScans.map((entry) => (
                <span
                  key={entry.id}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                    entry.status === 'added'
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                      : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span>
                    {entry.productName || entry.barcode}
                  </span>
                  <span className="opacity-65">({entry.timeStr})</span>
                </span>
              ))}
            </div>
          )}

          {/* Optional Manual Code Entry */}
          <form onSubmit={handleManualSubmit} className="flex items-center gap-1.5">
            <div className="relative flex-1">
              <Keyboard className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={
                  isBengali
                    ? 'অথবা বারকোড লিখে এন্টার দিন (যেমন SS-00001)...'
                    : 'Or type barcode manually (e.g. SS-00001)...'
                }
                className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 border border-[#CBEAD9] dark:border-slate-700 text-xs font-medium dark:text-white focus:border-[#00965E] focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={!manualCode.trim()}
              className="px-3 py-1.5 rounded-xl bg-slate-800 dark:bg-slate-700 hover:bg-slate-900 text-white text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
            >
              {isBengali ? 'যোগ' : 'Add'}
            </button>
          </form>

          {/* Bottom Bar: Turn Off Camera vs Open Cart */}
          <div className="pt-1 flex items-center gap-2">
            <button
              type="button"
              onClick={handleTurnOffCamera}
              className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>
                {isBengali ? 'ক্যামেরা বন্ধ করুন' : 'Turn Off Camera'}
              </span>
            </button>

            {onOpenCart && (
              <button
                type="button"
                onClick={() => {
                  stopCameraResources();
                  onClose();
                  onOpenCart();
                }}
                className="flex-[1.3] py-2.5 px-3 rounded-xl bg-[#00965E] hover:bg-[#057A50] text-white text-xs font-extrabold shadow-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ShoppingCart className="w-4 h-4" />
                <span>
                  {isBengali ? 'কার্ট ও বিল' : 'Cart & Checkout'} (
                  {toBengaliDigits(cartCount, language)} • ৳
                  {toBengaliDigits(formatMoney(cartTotal), language)})
                </span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

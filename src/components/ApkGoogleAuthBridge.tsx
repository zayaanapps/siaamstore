import React, { useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
} from 'lucide-react';
import {
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { auth, googleProvider } from '../firebase';

export const ApkGoogleAuthBridge: React.FC = () => {
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [accountEmail, setAccountEmail] = useState<string>('');
  const [callbackUrl, setCallbackUrl] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleChooseGoogleAccount = async () => {
    setErrorMessage(null);
    setStatus('loading');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      const idToken = credential?.idToken || '';
      const accessToken = credential?.accessToken || '';
      const email = result.user.email || '';

      try {
        await firebaseSignOut(auth);
      } catch {
        // Best-effort cleanup so Custom Tab session remains stateless
      }

      if (!idToken && !accessToken) {
        throw new Error(
          'Could not read Google authentication token. Please try selecting your account again.'
        );
      }

      const params = new URLSearchParams();
      if (idToken) {
        params.set('id_token', idToken);
      } else if (accessToken) {
        params.set('access_token', accessToken);
      }

      const deepLink = `siaamstore://auth?${params.toString()}`;
      setAccountEmail(email);
      setCallbackUrl(deepLink);
      setStatus('ready');

      window.location.href = deepLink;
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setStatus('idle');
        setErrorMessage('Google account selection was canceled. Tap below to try again.');
        return;
      }
      setStatus('error');
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Failed to connect with Google account. Please try again.'
      );
    }
  };

  return (
    <div className="min-h-screen w-full bg-gradient-to-b from-[#E9F7F3] via-[#F4FAF8] to-white flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-[420px] bg-white rounded-[28px] border border-[#DCECE6] shadow-[0_20px_50px_rgba(6,78,59,0.08)] overflow-hidden">
        <div className="h-1.5 w-full bg-gradient-to-r from-[#064E3B] via-[#00965E] to-[#0D9488]" />

        <div className="p-6 sm:p-7 flex flex-col items-center text-center">
          <div className="relative p-1.5 rounded-[24px] bg-gradient-to-br from-[#E6F8F0] via-white to-[#D1FAE5] border-[1.5px] border-[#A7F3D0] shadow-[0_10px_25px_rgba(0,168,107,0.16)] ring-4 ring-[#00965E]/10">
            <div className="w-[74px] h-[74px] rounded-[18px] overflow-hidden bg-[#1D3BB8] flex items-center justify-center">
              <img
                src="/assets/drawable/ic_siaam_store_logo.png"
                alt="Siaam Store Logo"
                className="w-full h-full object-cover scale-[1.04]"
              />
            </div>
          </div>

          <div className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#E6F8F0] border border-[#B5F1D6]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#059669]" />
            <span className="text-[10px] font-extrabold tracking-[0.1em] text-[#059669] uppercase">
              ANDROID DEVICE GOOGLE SIGN-IN
            </span>
          </div>

          <h1 className="mt-3 text-xl font-black text-[#064E3B] tracking-tight">
            সিয়াম স্টোর | Siaam Store
          </h1>

          {status === 'ready' && callbackUrl ? (
            <div className="w-full mt-5 space-y-4">
              <div className="p-4 rounded-2xl bg-[#ECFDF5] border border-[#A7F3D0] text-left space-y-1.5">
                <div className="flex items-center gap-2 text-[#065F46] font-extrabold text-sm">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Google Account Selected</span>
                </div>
                {accountEmail && (
                  <p className="text-xs font-bold text-[#047857] break-all">
                    {accountEmail}
                  </p>
                )}
                <p className="text-xs text-[#065F46]/90 leading-relaxed">
                  Returning you to the Siaam Store app now. If the app does not reopen automatically, tap the button below.
                </p>
              </div>

              <a
                href={callbackUrl}
                className="w-full h-[50px] rounded-[14px] bg-[#00965E] hover:bg-[#057A50] text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-sm transition"
              >
                <ExternalLink className="w-4 h-4" />
                <span>Return to Siaam Store App</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  setStatus('idle');
                  setCallbackUrl('');
                  setAccountEmail('');
                }}
                className="w-full h-[42px] rounded-[12px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs transition cursor-pointer"
              >
                Choose a Different Account
              </button>
            </div>
          ) : (
            <div className="w-full mt-3 space-y-4">
              <p className="text-xs font-medium text-[#64748B] leading-relaxed">
                Tap below to pick from the Google accounts already signed in on your Android device.
              </p>

              {errorMessage && (
                <div className="p-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] flex items-start gap-2 text-left">
                  <AlertCircle className="w-4 h-4 text-[#B91C1C] shrink-0 mt-0.5" />
                  <p className="text-xs font-semibold text-[#B91C1C] leading-relaxed">
                    {errorMessage}
                  </p>
                </div>
              )}

              <button
                type="button"
                disabled={status === 'loading'}
                onClick={() => void handleChooseGoogleAccount()}
                className="w-full h-[50px] rounded-[14px] bg-[#00965E] hover:bg-[#057A50] disabled:opacity-60 text-white font-bold text-sm flex items-center justify-center gap-2.5 shadow-sm transition cursor-pointer"
              >
                {status === 'loading' ? (
                  <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#FFFFFF"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27c3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10c5.35 0 9.25-3.67 9.25-9.09c0-1.15-.15-1.81-.15-1.81z"
                    />
                  </svg>
                )}
                <span>
                  {status === 'loading'
                    ? 'Opening Google Accounts...'
                    : 'Choose Device Google Account'}
                </span>
              </button>

              <a
                href="siaamstore://auth?canceled=1"
                className="w-full h-[42px] rounded-[12px] border border-slate-200 hover:bg-slate-50 text-slate-600 font-bold text-xs inline-flex items-center justify-center gap-1.5 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Cancel & Return to App</span>
              </a>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { ShieldCheck, ArrowRight } from 'lucide-react';

interface LoginScreenProps {
  onSignIn: () => Promise<void>;
  signingIn: boolean;
  authError: string | null;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onSignIn,
  signingIn,
  authError,
}) => {
  const [crestError, setCrestError] = useState(false);
  const [bannerError, setBannerError] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-4 py-8 sm:px-8">
      <div className="max-w-6xl w-full mx-auto bg-white border border-slate-200 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-6 p-8 sm:p-12 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3.5 mb-8">
              {!crestError ? (
                <img
                  src="/assets/aistudio/channels4_profile_6__df081c3c.jpg"
                  alt="Pak & World Strikers TKD Academy Logo"
                  referrerPolicy="no-referrer"
                  onError={() => setCrestError(true)}
                  className="w-12 h-12 rounded-full object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-6 h-6 text-red-500" />
                </div>
              )}
              <div>
                <div className="text-lg font-bold tracking-tight text-slate-900">
                  Pak &amp; World Strikers TKD Academy
                </div>
                <div className="text-xs text-slate-500">
                  Dojang Operations · WhatsApp Automation Portal
                </div>
              </div>
            </div>

            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 leading-tight [text-wrap:balance] mb-4">
              Run attendance, fee vouchers, training schedules, and WhatsApp replies from one desk.
            </h1>

            <p className="text-sm sm:text-base text-slate-600 leading-relaxed mb-8">
              Built for Pak &amp; World Strikers Taekwondo Academy coaches and administration to keep parents and athletes informed with zero manual follow-up friction.
            </p>

            <div className="divide-y divide-slate-100 border-y border-slate-100 mb-8">
              <div className="py-3 flex items-baseline justify-between gap-4">
                <span className="text-sm font-semibold text-slate-900">
                  01. Daily Roll Call &amp; Absentee Alerts
                </span>
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  Instant parent WhatsApp notices
                </span>
              </div>
              <div className="py-3 flex items-baseline justify-between gap-4">
                <span className="text-sm font-semibold text-slate-900">
                  02. Monthly Fee Vouchers
                </span>
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  Printable slips &amp; due reminders
                </span>
              </div>
              <div className="py-3 flex items-baseline justify-between gap-4">
                <span className="text-sm font-semibold text-slate-900">
                  03. Training Times &amp; Curriculum
                </span>
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  Batch schedules &amp; belt focus
                </span>
              </div>
              <div className="py-3 flex items-baseline justify-between gap-4">
                <span className="text-sm font-semibold text-slate-900">
                  04. Parent &amp; Athlete Reply Desk
                </span>
                <span className="text-xs text-slate-500 whitespace-nowrap">
                  Grounded English &amp; Roman Urdu replies
                </span>
              </div>
            </div>
          </div>

          <div>
            {authError && (
              <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {authError}
              </div>
            )}

            <button
              type="button"
              onClick={onSignIn}
              disabled={signingIn}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-3 px-6 py-3 rounded-lg border border-slate-300 bg-white text-slate-900 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer shadow-xs"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              <span>{signingIn ? 'Signing in...' : 'Sign in with Google'}</span>
              <ArrowRight className="w-4 h-4 text-slate-500" />
            </button>
            <p className="mt-3 text-xs text-slate-500">
              All student records, fee vouchers, and WhatsApp contacts are protected and scoped to your authenticated academy account.
            </p>
          </div>
        </div>

        <div className="lg:col-span-6 relative min-h-[380px] lg:min-h-full bg-[#070b14] flex items-center justify-center p-4 sm:p-6">
          {!bannerError ? (
            <img
              src="/assets/aistudio/WhatsApp_Image_2026-12-14_at_1.09.10_PM__1__0334b8fc.jpeg"
              alt="The Layers of Taekwondo — Pak & World Strikers TKD Academy"
              referrerPolicy="no-referrer"
              onError={() => setBannerError(true)}
              className="w-full h-full max-h-[720px] object-contain rounded-lg"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-slate-900 via-slate-800 to-red-950 flex items-center justify-center p-10 rounded-lg">
              <div className="text-center text-white">
                <ShieldCheck className="w-12 h-12 text-red-500 mx-auto mb-3" />
                <div className="text-lg font-semibold">Pak &amp; World Strikers Dojang</div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import type { Profile } from '../types/erp';

interface Props {
  onSignedIn: (profile: Profile) => void;
}

const BrandSewingIcon: React.FC<{ className?: string }> = ({ className = 'h-6 w-6' }) => (
  <svg viewBox="0 0 28 28" fill="none" className={className} aria-hidden="true">
    <rect x="4" y="20" width="20" height="3.2" rx="1.4" fill="currentColor" />
    <path
      d="M7.5 19.5V14.5C7.5 13.4 8.4 12.5 9.5 12.5H16.5V9.5C16.5 8.1 17.6 7 19 7H20.8C21.7 7 22.5 7.8 22.5 8.7V19.5"
      stroke="currentColor"
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M10.2 12.5V16.8" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    <circle cx="20.2" cy="11.2" r="1.4" fill="currentColor" />
    <path d="M14.5 6.8V9.5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    <rect x="12.6" y="4.8" width="3.8" height="2.2" rx="0.9" fill="currentColor" />
  </svg>
);

/**
 * Sign-in & registration page:
 * Strictly authenticates via Supabase Auth; roles & permissions come from PostgreSQL RLS.
 */
export const SignInPage: React.FC<Props> = ({ onSignedIn }) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    try {
      if (!isSupabaseConfigured || !supabase) {
        setError(
          'Supabase authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to sign in.',
        );
        return;
      }

      if (mode === 'signup') {
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: fullName.trim() || email.split('@')[0] },
          },
        });
        if (signUpErr) {
          setError(signUpErr.message);
          return;
        }
        if (data.session && data.user) {
          const { data: prof } = await supabase
            .from('profiles')
            .select('user_id, email, full_name, role, active')
            .eq('user_id', data.user.id)
            .single();
          if (prof) {
            onSignedIn(prof as Profile);
            return;
          }
        }
        setInfo('Account created! Ask an Admin to activate your profile and assign a role, then sign in.');
        setMode('signin');
        return;
      }

      const { data, error: authErr } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (authErr || !data.user) {
        setError(authErr?.message ?? 'Invalid credentials');
        return;
      }
      const { data: prof, error: profErr } = await supabase
        .from('profiles')
        .select('user_id, email, full_name, role, active')
        .eq('user_id', data.user.id)
        .single();
      if (profErr || !prof) {
        setError('Profile not found. Contact your factory Admin to initialize your account.');
        return;
      }
      onSignedIn(prof as Profile);
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError(null);
    if (!isSupabaseConfigured || !supabase) {
      setError(
        'Supabase authentication is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to sign in.',
      );
      return;
    }
    const { error: oauthErr } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (oauthErr) setError(oauthErr.message);
  };

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-gradient-to-br from-[#0E1B2E] via-[#0B2638] to-[#075E68] p-4 sm:p-6">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-24 -top-24 h-80 w-80 rounded-full bg-teal-400/15 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -right-24 h-80 w-80 rounded-full bg-cyan-400/15 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-md space-y-5 sm:space-y-6">
        <div className="flex items-center justify-center gap-3.5">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#14B8A6] to-[#0B7678] text-white shadow-lg shadow-teal-950/40 ring-1 ring-white/20">
            <BrandSewingIcon className="h-7 w-7" />
          </div>
          <div>
            <div className="text-xl font-extrabold tracking-tight text-white">GARMENTS MES</div>
            <div className="text-[10px] font-semibold tracking-[0.14em] text-cyan-200/90">
              PLANNING &amp; IE WEB PORTAL
            </div>
          </div>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-3xl border border-white/15 bg-white/95 p-5 shadow-2xl backdrop-blur-md sm:p-7"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-lg font-extrabold text-slate-900">
                {mode === 'signin' ? 'Sign in to workspace' : 'Create factory account'}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Role &amp; permissions are strictly enforced via PostgreSQL RLS.
              </p>
            </div>
            {isSupabaseConfigured && (
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'signin' ? 'signup' : 'signin');
                  setError(null);
                  setInfo(null);
                }}
                className="shrink-0 rounded-lg px-2 py-1 text-xs font-bold text-[#0D8A8C] hover:bg-teal-50"
              >
                {mode === 'signin' ? 'Sign up' : 'Sign in'}
              </button>
            )}
          </div>

          {!isSupabaseConfigured && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
              Supabase environment variables are missing. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable sign-in.
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {info && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
              {info}
            </div>
          )}

          {mode === 'signup' && (
            <label className="block text-xs">
              <span className="font-semibold text-slate-700">Full name</span>
              <div className="relative mt-1.5">
                <User className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-10 pr-3 text-sm outline-none transition focus:border-[#0D8A8C] focus:bg-white focus:ring-2 focus:ring-teal-500/15"
                />
              </div>
            </label>
          )}

          <label className="block text-xs">
            <span className="font-semibold text-slate-700">Work email</span>
            <div className="relative mt-1.5">
              <Mail className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-10 pr-3 text-sm outline-none transition focus:border-[#0D8A8C] focus:bg-white focus:ring-2 focus:ring-teal-500/15"
              />
            </div>
          </label>

          <label className="block text-xs">
            <span className="font-semibold text-slate-700">Password</span>
            <div className="relative mt-1.5">
              <Lock className="absolute left-3.5 top-3 h-4 w-4 text-slate-400" />
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="min-h-[42px] w-full rounded-xl border border-slate-200 bg-slate-50/50 py-2 pl-10 pr-11 text-sm outline-none transition focus:border-[#0D8A8C] focus:bg-white focus:ring-2 focus:ring-teal-500/15"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1.5 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={loading || !isSupabaseConfigured}
            className="min-h-[46px] w-full rounded-xl bg-[#0D8A8C] text-sm font-bold text-white shadow-sm shadow-teal-900/20 transition hover:bg-[#0A7072] disabled:opacity-60"
          >
            {loading ? 'Please wait...' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>

          {isSupabaseConfigured && (
            <button
              type="button"
              onClick={handleGoogle}
              className="min-h-[46px] w-full rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              Continue with Google
            </button>
          )}
        </form>
      </div>
    </div>
  );
};

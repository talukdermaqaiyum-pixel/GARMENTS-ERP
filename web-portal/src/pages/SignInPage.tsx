import React, { useState } from 'react';
import { Lock, Mail, User } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import type { Profile } from '../types/erp';

interface Props {
  onSignedIn: (profile: Profile) => void;
}

/**
 * Sign-in & registration page:
 * Strictly authenticates via Supabase Auth; roles & permissions come from PostgreSQL RLS.
 */
export const SignInPage: React.FC<Props> = ({ onSignedIn }) => {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-[#162238] via-[#0B2638] to-[#065A64] p-5">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-cyan-400 to-teal-700 text-2xl font-extrabold text-white shadow-lg">
            M
          </div>
          <div>
            <div className="text-xl font-extrabold tracking-tight text-white">GARMENTS MES</div>
            <div className="text-[10px] font-semibold tracking-[0.14em] text-cyan-200">
              PLANNING &amp; IE WEB PORTAL
            </div>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 rounded-2xl bg-white p-7 shadow-2xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h1 className="text-lg font-bold text-slate-900">
                {mode === 'signin' ? 'Sign in to workspace' : 'Create factory account'}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                Role &amp; permissions are strictly resolved from PostgreSQL RLS (no client selector).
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
                className="shrink-0 text-xs font-bold text-[#087F8C] hover:underline"
              >
                {mode === 'signin' ? 'Sign up' : 'Sign in'}
              </button>
            )}
          </div>

          {!isSupabaseConfigured && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-800">
              Supabase environment variables are missing. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable sign-in.
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {info && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
              {info}
            </div>
          )}

          {mode === 'signup' && (
            <label className="block text-xs">
              <span className="font-semibold text-slate-700">Full name</span>
              <div className="relative mt-1">
                <User className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-[#087F8C]"
                />
              </div>
            </label>
          )}

          <label className="block text-xs">
            <span className="font-semibold text-slate-700">Work email</span>
            <div className="relative mt-1">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@company.com"
                className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-[#087F8C]"
              />
            </div>
          </label>

          <label className="block text-xs">
            <span className="font-semibold text-slate-700">Password</span>
            <div className="relative mt-1">
              <Lock className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="password"
                required
                minLength={6}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-[#087F8C]"
              />
            </div>
          </label>

          <button
            type="submit"
            disabled={loading || !isSupabaseConfigured}
            className="min-h-[44px] w-full rounded-lg bg-[#087F8C] text-sm font-bold text-white transition hover:bg-[#06636D] disabled:opacity-60"
          >
            {loading ? 'Please wait...' : mode === 'signin' ? 'Sign in' : 'Create account'}
          </button>

          {isSupabaseConfigured && (
            <button
              type="button"
              onClick={handleGoogle}
              className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Continue with Google
            </button>
          )}
        </form>
      </div>
    </div>
  );
};

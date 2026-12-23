import React, { useState } from 'react';
import { Lock, Mail } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import { SEEDED_PROFILES } from '../data/seedData';
import type { Profile } from '../types/erp';

interface Props {
  onSignedIn: (profile: Profile) => void;
}

/**
 * Sign-in page matching UI/UX Spec v1.0 & Audit Fix #7:
 * Strictly NO role selector dropdown — roles come from Supabase profiles / RLS!
 */
export const SignInPage: React.FC<Props> = ({ onSignedIn }) => {
  const [email, setEmail] = useState('admin@factory.com');
  const [password, setPassword] = useState('demo');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (isSupabaseConfigured && supabase) {
        const { data, error: authErr } = await supabase.auth.signInWithPassword({ email, password });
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
          setError('Profile not found. Contact Admin.');
          return;
        }
        onSignedIn(prof as Profile);
      } else {
        const found = SEEDED_PROFILES.find((p) => p.email.toLowerCase() === email.trim().toLowerCase());
        if (!found) {
          onSignedIn({
            user_id: `pending-${Date.now()}`,
            email: email.trim().toLowerCase(),
            full_name: email.split('@')[0] ?? 'New User',
            role: 'viewer',
            active: false,
          });
          return;
        }
        if (password.trim().length < 3) {
          setError('Enter your password (use "demo" for preview accounts).');
          return;
        }
        onSignedIn(found);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signInWithOAuth({ provider: 'google' });
    } else {
      onSignedIn(SEEDED_PROFILES[0]);
    }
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
          <div>
            <h1 className="text-lg font-bold text-slate-900">Sign in to workspace</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              Role &amp; permissions are strictly resolved from PostgreSQL RLS (no client selector).
            </p>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <label className="block text-xs">
            <span className="font-semibold text-slate-700">Work email</span>
            <div className="relative mt-1">
              <Mail className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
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
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-[#087F8C]"
              />
            </div>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="min-h-[44px] w-full rounded-lg bg-[#087F8C] text-sm font-bold text-white transition hover:bg-[#06636D] disabled:opacity-60"
          >
            {loading ? 'Signing in...' : 'Sign in'}
          </button>

          <button
            type="button"
            onClick={handleGoogle}
            className="min-h-[44px] w-full rounded-lg border border-slate-200 bg-white text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            Continue with Google
          </button>

          {!isSupabaseConfigured && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] text-slate-600">
              <div className="mb-1.5 font-bold text-slate-700">Preview accounts (pw: demo)</div>
              <div className="grid grid-cols-1 gap-1 font-mono text-[10px]">
                {SEEDED_PROFILES.map((p) => (
                  <button
                    type="button"
                    key={p.user_id}
                    onClick={() => { setEmail(p.email); setPassword('demo'); }}
                    className="flex items-center justify-between rounded px-2 py-1 text-left hover:bg-slate-200/70"
                  >
                    <span>{p.email}</span>
                    <span className="font-sans font-semibold text-teal-700">
                      {p.active ? p.role : 'pending'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};

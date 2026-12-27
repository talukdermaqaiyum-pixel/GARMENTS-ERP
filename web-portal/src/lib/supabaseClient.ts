import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const rawUrl =
  import.meta.env.VITE_SUPABASE_URL ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_URL ||
  '';

const rawKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  '';

const supabaseUrl = rawUrl.trim();
const supabaseAnonKey = rawKey.trim();

const hasValidUrl =
  supabaseUrl.startsWith('http') && !supabaseUrl.includes('YOUR_PROJECT_REF');
const hasValidKey =
  supabaseAnonKey.length > 20 && !supabaseAnonKey.includes('YOUR_SUPABASE_ANON_KEY');

export const isSupabaseConfigured = hasValidUrl && hasValidKey;

export const supabaseConfigDiagnostic: string | null = isSupabaseConfigured
  ? null
  : !hasValidUrl && !hasValidKey
    ? 'Missing VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Vercel Production env'
    : !hasValidUrl
      ? 'Missing or invalid VITE_SUPABASE_URL in env'
      : 'Missing or invalid VITE_SUPABASE_ANON_KEY / PUBLISHABLE_KEY in env';

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    })
  : null;

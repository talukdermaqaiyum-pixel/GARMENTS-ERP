# Garments MES — React 18 Web Portal + Supabase Schema

## Quick Start

1. **Provision Supabase Database**
   - Run `../supabase/migrations/001_init_garments_mes.sql` in the Supabase SQL Editor.
   - Optionally run `../supabase/seed.sql` to populate Lines A–D, shifts (8h base + 2h OT), orders, and ST-1045 Operation Breakdown (18.00 min across 35 direct manpower).
   - Enable Email/Password and Google Auth in Supabase Authentication settings.

2. **Configure Web Portal**
   ```bash
   cd web-portal
   cp .env.example .env.local
   # Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
   npm install
   npm run test:formulas
   npm run dev
   ```

3. **Build for Cloudflare Pages / Production**
   ```bash
   npm run build
   ```
   Output directory: `dist/`.

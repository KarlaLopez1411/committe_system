# Stack técnico y comandos

## Stack

- **Next.js 15.5** (App Router) + **React 19** + **TypeScript 5.7** (strict,
  `noUnusedLocals`, `noUncheckedIndexedAccess`).
- **Tailwind CSS 3.4** (mobile-first). Spacing custom `touch: 44px` → clases
  `min-h-touch` / `min-w-touch` para áreas táctiles.
- **Supabase** (`@supabase/ssr` + `@supabase/supabase-js`) para auth, Postgres y
  RLS. Hosting objetivo: Vercel + Supabase Cloud.
- **Vitest** (jsdom) + **fast-check** para pruebas de propiedades.
- PWA: `public/manifest.webmanifest` + `public/sw.js`. Favicon en
  `public/favicon.svg` (config en `src/app/layout.tsx` → `metadata.icons`).

## Comandos

- Dev server (NO lo corre el agente; lo levanta el usuario): `npm run dev` →
  http://localhost:3000. Como es PWA, recargar con Cmd+Shift+R o incógnito.
- Typecheck: `npx tsc --noEmit`
- Build: `npm run build`
- Tests (entorno limpio para no leer secrets reales):
  `env -u SUPABASE_SERVICE_ROLE_KEY -u NEXT_PUBLIC_SUPABASE_URL -u NEXT_PUBLIC_SUPABASE_ANON_KEY npx vitest run`
  Baseline esperado: 336 passed / 8 skipped.
- Lint: `npm run lint` · Format: `npm run format`

## Verificación tras cambios

Siempre `tsc --noEmit`, `npm run build` y la suite de vitest antes de dar por
terminado. tsc/build suelen tardar; usa timeouts amplios.

## Base de datos

- Migraciones en `supabase/migrations/NNNN_*.sql`, numeradas secuencialmente e
  **idempotentes** (`ON CONFLICT DO NOTHING`, `IF NOT EXISTS`). La más reciente
  manda la numeración; revisa el directorio antes de crear una nueva.
- `.env.local` (gitignored) apunta a Supabase Cloud y tiene
  `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
  `SUPABASE_SERVICE_ROLE_KEY`. No existe `SUPABASE_DB_PASSWORD`.
- Aplicar migraciones: `npx supabase db push` (el `npm run db:update` apunta a un
  `scripts/db-update.sh` que NO existe). Para cambios DML simples se usan scripts
  one-off en `scripts/*.mjs` con el service role (patrón: dry-run por defecto,
  `--apply` para ejecutar; borrar los temporales de verificación al terminar).

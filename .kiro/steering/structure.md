# Estructura del proyecto y convenciones

## Layout

- `src/app/` — rutas (App Router).
  - `(auth)/` — login, registro, recuperar (público). `actions.ts` tiene
    `signUpAction` (crear comité = todos los roles; unirse por código = rol
    `member`), `signOutAction`.
  - `(app)/` — shell autenticado (`layout.tsx` con nav + logout). Una carpeta por
    sección: `dashboard`, `miembros`, `finanzas`, `actividades`, `cortes`,
    `bonos` (+ `[campaignId]`, `portal`), `reportes`, `auditoria`,
    `configuracion`, `usuarios`.
  - `api/` — route handlers.
- `src/components/` — `app-nav.tsx` (sidebar + hamburguesa móvil), `ui/`
  (`fab-modal.tsx`, `form-field.tsx`, `confirm-dialog.tsx`, `icons.tsx`,
  `app-logo.tsx`).
- `src/domain/` — núcleo puro, sin dependencias de infra: `types.ts`
  (`Ctx`, `Result<T>`, `ok`/`err`, `Money`), `money.ts`, `ledger.ts`.
- `src/server/` — capa de servicios (lógica de negocio). `*-service.ts` por
  dominio. `authz.ts` (`can`, `effectivePermissions`, `hasCommitteeAccess`).
  `actions/` = Server Actions ('use server') que resuelven `Ctx` y delegan al
  servicio. Todo aquí es efectivamente server-only.
- `src/lib/` — `supabase/` (clientes server/browser), `date.ts`
  (`periodFirstOfMonth`, `firstOfMonthIso`, `currentMonthValue`),
  `route-permissions.ts` (mapa ruta→permiso).
- `supabase/migrations/` — SQL numerado. `scripts/` — utilidades one-off `.mjs`.

## Patrones clave

- **Result, no excepciones**: los servicios devuelven `Result<T>` (`ok`/`err`
  con código estable + mensaje en español). Las Server Actions envuelven en
  try/catch para no lanzar al cliente (un throw aparece como `[object Event]`).
- **Resolución de Ctx**: el `middleware.ts` resuelve usuario/comité/permisos por
  request y los inyecta como headers `x-sac-*`. Server Components/Actions los
  leen vía `resolveActionCtx()`.
- **Autorización en 3 capas (defensa en profundidad)**:
  1. `middleware.ts` + `src/lib/route-permissions.ts` bloquean navegación por
     ruta.
  2. UI: `src/server/actions/page-perms.ts` (`resolvePagePerms`) calcula flags
     booleanas en el Server Component y se pasan a componentes cliente para
     ocultar/deshabilitar botones. Los componentes cliente NO pueden importar
     `can`/`resolveActionCtx` (son server-only).
  3. Servicio: cada método vuelve a validar con `can(ctx, 'permiso')`.
- **Clientes Supabase**: `createSupabaseServerClient()` respeta RLS (identidad
  del usuario); `createSupabaseAdminClient()` usa service_role y OMITE RLS (solo
  servidor, operaciones administrativas/RPC). Nunca exponer service_role al
  cliente.
- **UI**: Server Component hace fetch y pasa props; interactividad en un
  componente cliente hermano (`'use client'`). Tabs + FAB (`FabModal`) para
  crear; listas con paginación de 20 (`ListPager`).

## Convenciones de código

- Alias de import `@/*` → `src/*`.
- TypeScript strict: nada de variables/parámetros sin usar; cuida
  `noUncheckedIndexedAccess`.
- Pruebas junto al código (`*.test.ts`) y de propiedades (`*.property.test.ts`
  con fast-check). No agregar tests salvo que se pidan, pero no romper el
  baseline (336/8).
- No crear archivos .md salvo que el usuario lo pida.

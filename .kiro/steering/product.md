# SAC — Sistema de Administración Comunitaria

PWA multi-comité (multi-tenant) para administrar un comité comunitario: finanzas
(cuentas, ingresos, egresos, transferencias, cortes de caja), miembros y sus
aportaciones mensuales, actividades, y una campaña de bonos (números, vendedores,
pagos mensuales y entrega de premios).

## Conceptos de dominio

- **Comité**: tenant raíz. Todo dato cuelga de `committee_id` y queda aislado por
  RLS. Los usuarios pertenecen a un comité vía `committee_users` (status activo).
- **Roles y permisos**: catálogo fijo de 9 roles (superadmin, committee_admin,
  president, treasurer, secretary, clerk, bonus_seller, auditor, member) con
  permisos tipo `recurso.accion` (p. ej. `transactions.approve`, `members.read`,
  `committee.manage`, `users.manage`, `bonuses.read`). Los permisos EFECTIVOS son
  la unión de los permisos de todos los roles del usuario en el comité activo.
- **Dinero**: SIEMPRE string decimal exacto (`Money`), nunca float. El saldo de
  una cuenta es DERIVADO (`opening_balance + suma de ledger_entries`), no se
  guarda. Toda operación financiera escribe en `financial_transactions` +
  `ledger_entries`; algunas vía RPC transaccional (rpc_register_income,
  rpc_register_expense, rpc_transfer, rpc_void_transaction, rpc_pay_prize).
- **Bonos**: modelo actual = `bonus_number_ledger` (una fila por número con
  `pagos` JSONB `{ "1": true, ... }` por mes). Pagos de bono y premios se
  reflejan en caja como transacciones (`source_type` 'bonus' / 'bonus_prize').
- **Aportaciones**: tabla `contributions`, una fila por (miembro, periodo).
  `period` siempre normalizado al primer día del mes (`YYYY-MM-01`). Miembros con
  `monthly_commitment` tienen un `monthly_amount` (default 100).

## Idioma

Toda la UI, mensajes de error y textos de cara al usuario van en **español**.
Comentarios y nombres de código pueden mezclar, pero prioriza el español en lo
que el usuario ve.

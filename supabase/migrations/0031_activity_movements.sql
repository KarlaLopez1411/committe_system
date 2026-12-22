-- =====================================================================
-- 0031 — Control de ingresos y gastos por actividad
-- =====================================================================
-- Los movimientos de una actividad se registran en `activity_movements` y NO
-- afectan la caja mientras la actividad está planeada/activa. Al FINALIZAR la
-- actividad, se generan en la caja principal un ingreso (total de ingresos) y
-- un egreso (total de gastos), ligados a la actividad, y la actividad se
-- bloquea (no admite más movimientos).
--
-- Idempotente (IF NOT EXISTS / DROP POLICY IF EXISTS).
-- =====================================================================

CREATE TABLE IF NOT EXISTS activity_movements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  committee_id UUID NOT NULL REFERENCES committees(id),
  activity_id UUID NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  amount NUMERIC(16,2) NOT NULL CHECK (amount > 0),
  movement_date DATE NOT NULL,
  concept TEXT NOT NULL CHECK (length(trim(concept)) BETWEEN 1 AND 200),
  category_id UUID REFERENCES transaction_categories(id),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_movements_committee ON activity_movements (committee_id);
CREATE INDEX IF NOT EXISTS idx_activity_movements_activity ON activity_movements (activity_id);

-- Datos de la finalización (paso a caja).
ALTER TABLE activities ADD COLUMN IF NOT EXISTS finalized_at TIMESTAMPTZ;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS finalized_by UUID;
ALTER TABLE activities ADD COLUMN IF NOT EXISTS income_transaction_id UUID REFERENCES financial_transactions(id);
ALTER TABLE activities ADD COLUMN IF NOT EXISTS expense_transaction_id UUID REFERENCES financial_transactions(id);

-- ── RLS (mismo patrón multi-tenant) ─────────────────────────────────────────
ALTER TABLE activity_movements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS activity_movements_select ON activity_movements;
CREATE POLICY activity_movements_select ON activity_movements
  FOR SELECT USING (has_committee_access(committee_id));
DROP POLICY IF EXISTS activity_movements_insert ON activity_movements;
CREATE POLICY activity_movements_insert ON activity_movements
  FOR INSERT WITH CHECK (has_committee_access(committee_id));
DROP POLICY IF EXISTS activity_movements_update ON activity_movements;
CREATE POLICY activity_movements_update ON activity_movements
  FOR UPDATE USING (has_committee_access(committee_id))
             WITH CHECK (has_committee_access(committee_id));
DROP POLICY IF EXISTS activity_movements_delete ON activity_movements;
CREATE POLICY activity_movements_delete ON activity_movements
  FOR DELETE USING (has_committee_access(committee_id));

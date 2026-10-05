-- =====================================================================
-- 0030 — Estado de cobro/entrega del bono por responsable y mes
-- =====================================================================
-- Separa el flujo de cobro de bonos en dos pasos por (responsable, campaña, mes):
--   'cobrado'  = el vendedor ya juntó el dinero de sus números, pero AÚN NO lo
--                entregó a tesorería. NO afecta la caja.
--   'entregado'= el vendedor entregó a tesorería. Esto corresponde al pago que
--                marca pagos[mes]=true en bonus_number_ledger y genera el ingreso.
--
-- Una fila por (campaign_id, seller_id, month). El estado avanza cobrado→entregado.
-- =====================================================================

CREATE TABLE IF NOT EXISTS bonus_seller_month_status (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  committee_id UUID NOT NULL REFERENCES committees(id),
  campaign_id UUID NOT NULL REFERENCES bonus_campaigns(id),
  seller_id UUID NOT NULL REFERENCES bonus_sellers(id),
  month INT NOT NULL CHECK (month BETWEEN 1 AND 12),
  status TEXT NOT NULL CHECK (status IN ('cobrado', 'entregado')),
  created_by UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, seller_id, month)
);

CREATE INDEX IF NOT EXISTS idx_bonus_seller_month_status_committee ON bonus_seller_month_status (committee_id);
CREATE INDEX IF NOT EXISTS idx_bonus_seller_month_status_campaign ON bonus_seller_month_status (campaign_id);
CREATE INDEX IF NOT EXISTS idx_bonus_seller_month_status_seller ON bonus_seller_month_status (seller_id);

-- ── RLS (mismo patrón multi-tenant) ─────────────────────────────────────────
ALTER TABLE bonus_seller_month_status ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bonus_seller_month_status_select ON bonus_seller_month_status;
CREATE POLICY bonus_seller_month_status_select ON bonus_seller_month_status
  FOR SELECT USING (has_committee_access(committee_id));
DROP POLICY IF EXISTS bonus_seller_month_status_insert ON bonus_seller_month_status;
CREATE POLICY bonus_seller_month_status_insert ON bonus_seller_month_status
  FOR INSERT WITH CHECK (has_committee_access(committee_id));
DROP POLICY IF EXISTS bonus_seller_month_status_update ON bonus_seller_month_status;
CREATE POLICY bonus_seller_month_status_update ON bonus_seller_month_status
  FOR UPDATE USING (has_committee_access(committee_id))
             WITH CHECK (has_committee_access(committee_id));
DROP POLICY IF EXISTS bonus_seller_month_status_delete ON bonus_seller_month_status;
CREATE POLICY bonus_seller_month_status_delete ON bonus_seller_month_status
  FOR DELETE USING (has_committee_access(committee_id));

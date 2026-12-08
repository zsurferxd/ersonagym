-- Add covering B-tree indexes for unindexed staff foreign keys (Supabase advisor 0001)
CREATE INDEX IF NOT EXISTS idx_cashier_expenses_recorded_by
  ON public.cashier_expenses (recorded_by);

CREATE INDEX IF NOT EXISTS idx_deletion_requests_reviewed_by
  ON public.deletion_requests (reviewed_by);

CREATE INDEX IF NOT EXISTS idx_inventory_movements_recorded_by
  ON public.inventory_movements (recorded_by);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_deleted_by
  ON public.ledger_entries (deleted_by);

CREATE INDEX IF NOT EXISTS idx_member_visits_deleted_by
  ON public.member_visits (deleted_by);

CREATE INDEX IF NOT EXISTS idx_shifts_deleted_by
  ON public.shifts (deleted_by);

CREATE INDEX IF NOT EXISTS idx_transactions_deleted_by
  ON public.transactions (deleted_by);

CREATE INDEX IF NOT EXISTS idx_visits_deleted_by
  ON public.visits (deleted_by);

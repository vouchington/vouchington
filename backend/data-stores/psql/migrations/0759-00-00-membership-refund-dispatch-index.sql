-- A single due-order walk must cover both unleased work and leased work.
CREATE INDEX IF NOT EXISTS idx_membership_operation_execution_work_items__dispatch_due
  ON membership_operation_execution_work_items (available_at, membership_operation_id);

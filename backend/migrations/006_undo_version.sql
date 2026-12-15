-- The version of the receipt a step that can be taken back left behind. Saved again since (new results after a retest,
-- a hand-over), and the step can no longer be taken back: that would erase the work done after it.
-- Rows kept before this have none, and are judged as before.
alter table receipt_undo add column if not exists version integer;

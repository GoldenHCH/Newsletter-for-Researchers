-- When each "What are you working on now?" answer was saved, so answers given
-- under the old privacy wording are never used for weekly ideas.
-- working_on_saved_at is written only by new code (saveWorkingOn) when an
-- answer is saved. NULL means the answer predates the new privacy wording.
-- working_on_cleared_at is set by hand after a pre-cutoff reader was told and
-- did not object within 7 days.
-- No default and no backfill: existing rows must stay NULL.
alter table accounts add column if not exists working_on_saved_at timestamptz;
alter table accounts add column if not exists working_on_cleared_at timestamptz;

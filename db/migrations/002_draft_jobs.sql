-- Durable history for one automated draft generation job per household/week.
CREATE TABLE draft_generation_jobs (
  household_id text NOT NULL REFERENCES household(id) ON DELETE CASCADE,
  week_start date NOT NULL CHECK (EXTRACT(ISODOW FROM week_start) = 1),
  status text NOT NULL CHECK (status IN ('running', 'succeeded', 'failed', 'skipped')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempt_at timestamptz NOT NULL,
  completed_at timestamptz,
  detail text,
  PRIMARY KEY (household_id, week_start),
  CHECK (completed_at >= last_attempt_at)
);

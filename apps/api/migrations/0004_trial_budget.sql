-- Simulation only. No row means no dispatch. Amounts are integer micro-yen.
CREATE TABLE trial_policy(
 id INTEGER PRIMARY KEY CHECK(id=1),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 total_cap INTEGER NOT NULL CHECK(total_cap BETWEEN 0 AND 500000000),
 family_cap INTEGER NOT NULL CHECK(family_cap BETWEEN 0 AND 500000000),
 attempt_cap INTEGER NOT NULL CHECK(attempt_cap BETWEEN 0 AND 20)
) STRICT;

-- Deliberately independent of job/family deletion. Keep the monthly ceiling intact.
-- No prompt, user, answer, credentials, raw job ID or family ID.
CREATE TABLE trial_attempts(
 generation TEXT NOT NULL,
 attempt INTEGER NOT NULL CHECK(attempt BETWEEN 1 AND 4),
 family_tag TEXT NOT NULL,
 month TEXT NOT NULL,
 reserved INTEGER NOT NULL CHECK(reserved=25000000),
 state TEXT NOT NULL CHECK(state IN ('held','retryable','complete','uncertain')),
 created INTEGER NOT NULL DEFAULT(unixepoch()),
 input_chars INTEGER NOT NULL,
 output_chars INTEGER,
 elapsed_ms INTEGER,
 PRIMARY KEY(generation,attempt)
) STRICT;
CREATE INDEX trial_month ON trial_attempts(month,family_tag);
CREATE UNIQUE INDEX trial_one_dispatch ON trial_attempts(generation) WHERE state!='retryable';

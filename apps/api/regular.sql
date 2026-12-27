-- Separate, fresh ordinary database only, after the shared migrations.
-- Mixed pilot grants and enrollment windows are forbidden.
CREATE TABLE registrations (
 subject_tag TEXT PRIMARY KEY CHECK(length(subject_tag)=43),
 consent TEXT NOT NULL CHECK(consent='register-v1'),
 created INTEGER NOT NULL DEFAULT(unixepoch())
) STRICT;
CREATE TRIGGER ordinary_only BEFORE INSERT ON registrations
WHEN EXISTS(SELECT 1 FROM pilot) OR EXISTS(SELECT 1 FROM enrollment)
BEGIN SELECT RAISE(ABORT,'mixed identity stores'); END;
CREATE TRIGGER no_grants BEFORE INSERT ON pilot
BEGIN SELECT RAISE(ABORT,'ordinary database'); END;
CREATE TRIGGER no_windows BEFORE INSERT ON enrollment
BEGIN SELECT RAISE(ABORT,'ordinary database'); END;

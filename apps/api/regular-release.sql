-- After regular.sql, only on the separate ordinary database. Empty = closed.
CREATE TABLE regular_identity (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), marker TEXT UNIQUE NOT NULL
) STRICT;
CREATE TRIGGER registration_capacity BEFORE INSERT ON registrations
WHEN NOT EXISTS(SELECT 1 FROM registrations WHERE subject_tag=NEW.subject_tag)
AND (SELECT count(*) FROM registrations)>=20
BEGIN SELECT RAISE(ABORT,'registration capacity'); END;
CREATE TRIGGER session_capacity BEFORE INSERT ON sessions
WHEN (SELECT count(*) FROM sessions WHERE device=NEW.device AND revoked=0 AND expires>unixepoch())>=20
BEGIN SELECT RAISE(ABORT,'session capacity'); END;

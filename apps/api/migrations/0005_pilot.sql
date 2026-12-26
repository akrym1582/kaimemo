-- Canonical Google issuer. subject_tag = base64url(SHA-256("google:" || verified sub)).
-- Slots > 2 are reserved for isolated multi-family integration fixtures.
CREATE TABLE pilot(
 slot INTEGER PRIMARY KEY CHECK(slot BETWEEN 1 AND 5),
 issuer TEXT NOT NULL CHECK(issuer='https://accounts.google.com'),
 subject_tag TEXT UNIQUE NOT NULL CHECK(length(subject_tag)=43)
) STRICT;
-- No existing session was admitted under this policy.
UPDATE sessions SET revoked=1 WHERE revoked=0;
CREATE TRIGGER pilot_immutable BEFORE UPDATE ON pilot
BEGIN SELECT RAISE(ABORT,'remove grant before replacement'); END;
CREATE TRIGGER pilot_revoke AFTER DELETE ON pilot
BEGIN
 UPDATE sessions SET revoked=1 WHERE device IN
 (SELECT id FROM devices WHERE user_id=OLD.subject_tag);
END;

-- One operator-opened window. No user, device, session or token in this table.
CREATE TABLE enrollment (
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 window_id TEXT UNIQUE NOT NULL DEFAULT (lower(hex(randomblob(16)))),
 slot INTEGER NOT NULL CHECK(slot IN (1,2)),
 expires INTEGER NOT NULL DEFAULT (unixepoch()+300),
 subject_tag TEXT CHECK(length(subject_tag)=43),
 receipt TEXT CHECK(length(receipt)=32),
 CHECK((subject_tag IS NULL)=(receipt IS NULL))
) STRICT;
ALTER TABLE challenges ADD COLUMN enrollment_id TEXT;
CREATE TRIGGER enrollment_open BEFORE INSERT ON enrollment
WHEN NEW.expires>unixepoch()+300 OR EXISTS(SELECT 1 FROM pilot WHERE slot=NEW.slot)
BEGIN SELECT RAISE(ABORT,'unavailable'); END;
-- Invalidate even unclaimed windows on roster changes. A stale approval
-- cannot restore a revoked subject. Triggers run inside the roster write.
CREATE TRIGGER enrollment_granted AFTER INSERT ON pilot
BEGIN DELETE FROM enrollment; END;
CREATE TRIGGER enrollment_revoked AFTER DELETE ON pilot
BEGIN DELETE FROM enrollment; END;

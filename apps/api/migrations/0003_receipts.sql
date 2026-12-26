CREATE TABLE receipt_jobs(
 family TEXT NOT NULL,actor TEXT NOT NULL,sid TEXT NOT NULL REFERENCES sessions(id),
 job TEXT NOT NULL,generation TEXT NOT NULL DEFAULT (lower(hex(randomblob(16)))),month TEXT NOT NULL, hash TEXT NOT NULL, prompt TEXT, answer TEXT,
 state TEXT NOT NULL,expires INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,
 lease INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(family,job),
 FOREIGN KEY(family,actor) REFERENCES members(family,user_id) ON DELETE CASCADE
);
CREATE INDEX job_expiry ON receipt_jobs(expires);
CREATE TABLE usage(
 family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
 month TEXT NOT NULL, reserved INTEGER NOT NULL DEFAULT 0,calls INTEGER NOT NULL DEFAULT 0,
 input_chars INTEGER NOT NULL DEFAULT 0,output_chars INTEGER NOT NULL DEFAULT 0,
 elapsed_ms INTEGER NOT NULL DEFAULT 0,estimated_micros INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(family,month)
);
CREATE TRIGGER clear_receipts AFTER UPDATE OF revoked ON sessions WHEN NEW.revoked=1
BEGIN DELETE FROM receipt_jobs WHERE sid=NEW.id; END;

CREATE TRIGGER reserve_receipt AFTER INSERT ON receipt_jobs
BEGIN
 INSERT INTO usage(family,month,reserved) VALUES(NEW.family,NEW.month,1)
 ON CONFLICT(family,month) DO UPDATE SET reserved=reserved+1;
END;

-- A cancelled job releases its slot only before the first provider attempt.
CREATE TRIGGER release_receipt AFTER UPDATE OF state ON receipt_jobs
WHEN NEW.state='cancelled' AND OLD.state IN ('queued','running') AND OLD.attempts=0
BEGIN
 UPDATE usage SET reserved=reserved-1 WHERE family=OLD.family AND month=OLD.month;
END;
CREATE TRIGGER expire_receipt AFTER DELETE ON receipt_jobs
WHEN OLD.state='queued' AND OLD.attempts=0
BEGIN
 UPDATE usage SET reserved=reserved-1 WHERE family=OLD.family AND month=OLD.month;
END;

-- Keep only the opaque ID for replay protection, scoped to the family's lifetime.
CREATE TABLE retired_jobs(family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
 job TEXT NOT NULL, PRIMARY KEY(family,job));
CREATE TRIGGER retire_receipt AFTER DELETE ON receipt_jobs
BEGIN
 INSERT OR IGNORE INTO retired_jobs SELECT id,OLD.job FROM families WHERE id=OLD.family;
END;

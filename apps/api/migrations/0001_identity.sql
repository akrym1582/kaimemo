-- All expirations are Unix seconds. No raw refresh or invitation secrets.
CREATE TABLE users (id TEXT PRIMARY KEY, disabled INTEGER NOT NULL DEFAULT 0);
CREATE TABLE devices (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id),
 jkt TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0,
 UNIQUE(user_id,jkt)
);
CREATE TABLE sessions (
 id TEXT PRIMARY KEY, device TEXT NOT NULL REFERENCES devices(id),
 refresh TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL,
 revoked INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX sessions_device ON sessions(device);
CREATE TABLE spent (hash TEXT PRIMARY KEY, sid TEXT NOT NULL REFERENCES sessions(id));
CREATE TABLE challenges (hash TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE proofs (
 jkt TEXT NOT NULL, jti TEXT NOT NULL, expires INTEGER NOT NULL,
 PRIMARY KEY(jkt,jti)
);
CREATE INDEX proofs_expiry ON proofs(expires);
CREATE TABLE families (id TEXT PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE members (
 family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL REFERENCES users(id),
 role TEXT NOT NULL CHECK(role IN ('owner','member')),
 PRIMARY KEY(family,user_id)
);
CREATE INDEX members_user ON members(user_id);
CREATE TABLE invitations (
 hash TEXT PRIMARY KEY, family TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
 expires INTEGER NOT NULL
);

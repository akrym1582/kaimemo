-- Apply once after luna.sql, separately from the six existing migrations.
-- No grants, limits or paid access are provisioned by this schema.
CREATE TABLE owner_luna (
 actor TEXT NOT NULL REFERENCES pilot(subject_tag) ON DELETE CASCADE,
 family TEXT NOT NULL,
 expires INTEGER NOT NULL,
 PRIMARY KEY(actor,family),
 FOREIGN KEY(family,actor) REFERENCES members(family,user_id) ON DELETE CASCADE
) STRICT;
CREATE TABLE owner_limits (
 id INTEGER PRIMARY KEY CHECK(id=1),
 family_day INTEGER NOT NULL CHECK(family_day BETWEEN 1 AND 50000000),
 family_month INTEGER NOT NULL CHECK(family_month BETWEEN 1 AND 1550000000),
 lifetime INTEGER NOT NULL CHECK(lifetime BETWEEN 1 AND 5000000000)
) STRICT;

-- One private, fixed trial window. Not the normal owner policy.
CREATE TABLE owner_trial (
 id INTEGER PRIMARY KEY CHECK(id=1),
 starts INTEGER NOT NULL CHECK(starts>0),
 expires INTEGER NOT NULL CHECK(expires>starts AND expires-starts<=604800),
 stopped INTEGER NOT NULL DEFAULT 0 CHECK(stopped IN(0,1))
) STRICT;

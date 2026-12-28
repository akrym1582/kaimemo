-- Isolated D1 or reviewed additive owner migration. With no approved policy, no request can reserve.
CREATE TABLE luna_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), expires INTEGER NOT NULL,
 global_day INTEGER NOT NULL, global_month INTEGER NOT NULL,
 user_day INTEGER NOT NULL, user_month INTEGER NOT NULL,
 bytes_day INTEGER NOT NULL, images_day INTEGER NOT NULL,
 CHECK(global_day BETWEEN 1 AND 500000000 AND global_month BETWEEN 1 AND 2000000000
 AND user_day BETWEEN 1 AND global_day AND user_month BETWEEN 1 AND global_month
 AND bytes_day BETWEEN 1 AND 20000000 AND images_day BETWEEN 0 AND 50)
) STRICT;
CREATE TABLE luna_usage (
 job TEXT PRIMARY KEY, actor TEXT NOT NULL, family TEXT NOT NULL, device TEXT NOT NULL,
 created INTEGER NOT NULL DEFAULT(unixepoch()), mode TEXT NOT NULL, bytes INTEGER NOT NULL,
 held INTEGER NOT NULL, charged INTEGER NOT NULL, state TEXT NOT NULL,
 input INTEGER, output INTEGER
) STRICT;
CREATE INDEX luna_period ON luna_usage(created);

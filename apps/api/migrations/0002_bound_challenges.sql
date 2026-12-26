-- Existing unsigned login challenges must no longer be redeemable.
DELETE FROM challenges;
ALTER TABLE challenges ADD COLUMN jkt TEXT NOT NULL DEFAULT '';
ALTER TABLE families ADD COLUMN deleting INTEGER NOT NULL DEFAULT 0;

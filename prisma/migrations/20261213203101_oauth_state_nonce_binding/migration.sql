-- Phase 3 (ADR 0008): OAuth login state also stores the hashed OIDC nonce and
-- the hashed browser binding value.
--
-- OAuth states live for 10 minutes and none issued before this migration can
-- complete the new flow (it has no nonce or binding), so any leftover rows are
-- deleted first. That makes NOT NULL safe on a non-empty table and loses
-- nothing durable. Rollback: drop the two columns.
DELETE FROM "oauth_states";

-- AlterTable
ALTER TABLE "oauth_states" ADD COLUMN     "bindingHash" TEXT NOT NULL,
ADD COLUMN     "nonceHash" TEXT NOT NULL;

-- Additive performance indexes (2026-12-08 audit). No columns or tables are
-- changed; no data is rewritten. Safe to apply on a live database.
-- If your deployment applies schema changes with `prisma db push` instead of
-- `prisma migrate deploy`, the same indexes are in prisma/schema.prisma and
-- `db push` will create them for you - do not run this file twice.

CREATE INDEX `FollowUp_status_dueDate_idx` ON `FollowUp`(`status`,`dueDate`);
CREATE INDEX `CampaignMessage_campaignId_status_createdAt_idx` ON `CampaignMessage`(`campaignId`,`status`,`createdAt`);
CREATE INDEX `ChatMessage_externalId_idx` ON `ChatMessage`(`externalId`);

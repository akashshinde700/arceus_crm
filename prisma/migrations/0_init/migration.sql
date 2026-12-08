-- Baseline migration generated from prisma/schema.prisma
-- Regenerate with: node scripts/generate-baseline-migration.mjs > prisma/migrations/0_init/migration.sql

CREATE TABLE `TeamMember` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NOT NULL,
    `role` VARCHAR(191) NOT NULL DEFAULT 'REP',
    `color` VARCHAR(191) NOT NULL DEFAULT '#10b981',
    `phone` VARCHAR(191) NULL,
    `active` BOOLEAN NOT NULL DEFAULT TRUE,
    `passwordHash` VARCHAR(191) NULL,
    `waInstance` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    UNIQUE INDEX `TeamMember_email_key`(`email`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Contact` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `email` VARCHAR(191) NULL,
    `phone` VARCHAR(191) NULL,
    `company` VARCHAR(191) NULL,
    `position` VARCHAR(191) NULL,
    `source` VARCHAR(191) NOT NULL DEFAULT 'MANUAL',
    `status` VARCHAR(191) NOT NULL DEFAULT 'NEW',
    `tags` VARCHAR(191) NOT NULL DEFAULT '',
    `city` VARCHAR(191) NULL,
    `address` VARCHAR(191) NULL,
    `website` VARCHAR(191) NULL,
    `rating` INTEGER NOT NULL DEFAULT 3,
    `score` INTEGER NOT NULL DEFAULT 50,
    `machineInterest` VARCHAR(191) NULL,
    `notes` TEXT NULL,
    `doNotContact` BOOLEAN NOT NULL DEFAULT FALSE,
    `notInterestedAt` DATETIME(3) NULL,
    `cooldownNotified` BOOLEAN NOT NULL DEFAULT FALSE,
    `forwardedNote` TEXT NULL,
    `enrichedAt` DATETIME(3) NULL,
    `enrichAttempts` INTEGER NOT NULL DEFAULT 0,
    `assignedToId` VARCHAR(191) NULL,
    `clientId` VARCHAR(191) NULL,
    `category` VARCHAR(191) NULL,
    `categoryAt` DATETIME(3) NULL,
    `groupNo` INTEGER NULL,
    `ownerGroupNo` INTEGER NULL,
    `ownerGroupOf` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    INDEX `Contact_category_idx`(`category`),
    INDEX `Contact_groupNo_idx`(`groupNo`),
    INDEX `Contact_ownerGroupNo_idx`(`ownerGroupNo`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Deal` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `value` DOUBLE NOT NULL DEFAULT 0,
    `currency` VARCHAR(191) NOT NULL DEFAULT 'INR',
    `stage` VARCHAR(191) NOT NULL DEFAULT 'NEW_ENQUIRY',
    `probability` INTEGER NOT NULL DEFAULT 20,
    `contactId` VARCHAR(191) NULL,
    `machineId` VARCHAR(191) NULL,
    `quantity` INTEGER NOT NULL DEFAULT 1,
    `quoteNumber` VARCHAR(191) NULL,
    `assignedToId` VARCHAR(191) NULL,
    `expectedCloseDate` DATETIME(3) NULL,
    `closedAt` DATETIME(3) NULL,
    `notes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `FollowUp` (
    `id` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `type` VARCHAR(191) NOT NULL DEFAULT 'TASK',
    `dueDate` DATETIME(3) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `priority` VARCHAR(191) NOT NULL DEFAULT 'MEDIUM',
    `contactId` VARCHAR(191) NULL,
    `dealId` VARCHAR(191) NULL,
    `assignedToId` VARCHAR(191) NULL,
    `completedAt` DATETIME(3) NULL,
    `ownerAlertedAt` DATETIME(3) NULL,
    `customerNudgedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Activity` (
    `id` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `content` TEXT NOT NULL,
    `contactId` VARCHAR(191) NULL,
    `dealId` VARCHAR(191) NULL,
    `userId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `WhatsAppLog` (
    `id` VARCHAR(191) NOT NULL,
    `toPhone` VARCHAR(191) NOT NULL,
    `message` TEXT NOT NULL,
    `template` TEXT NULL,
    `mediaUrl` TEXT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'SENT',
    `error` TEXT NULL,
    `contactId` VARCHAR(191) NULL,
    `dealId` VARCHAR(191) NULL,
    `sentById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `EmailLog` (
    `id` VARCHAR(191) NOT NULL,
    `toEmail` VARCHAR(191) NOT NULL,
    `cc` VARCHAR(191) NULL,
    `bcc` VARCHAR(191) NULL,
    `subject` TEXT NOT NULL,
    `body` TEXT NOT NULL,
    `attachments` TEXT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'SENT',
    `error` TEXT NULL,
    `contactId` VARCHAR(191) NULL,
    `dealId` VARCHAR(191) NULL,
    `sentById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `MediaAsset` (
    `id` VARCHAR(191) NOT NULL,
    `filename` VARCHAR(191) NOT NULL,
    `original` VARCHAR(191) NOT NULL,
    `mime` VARCHAR(191) NOT NULL,
    `size` INTEGER NOT NULL,
    `url` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AiAgent` (
    `id` VARCHAR(191) NOT NULL,
    `key` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `role` VARCHAR(191) NOT NULL,
    `color` VARCHAR(191) NOT NULL DEFAULT '#10b981',
    `emoji` VARCHAR(191) NOT NULL DEFAULT '🤖',
    `persona` TEXT NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `tasksDone` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    UNIQUE INDEX `AiAgent_key_key`(`key`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AiChatMessage` (
    `id` VARCHAR(191) NOT NULL,
    `agentKey` VARCHAR(191) NOT NULL,
    `role` VARCHAR(191) NOT NULL,
    `content` TEXT NOT NULL,
    `agentId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Campaign` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `channel` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'RUNNING',
    `subject` TEXT NULL,
    `body` TEXT NOT NULL,
    `mediaUrl` TEXT NULL,
    `attachments` TEXT NULL,
    `system` BOOLEAN NOT NULL DEFAULT FALSE,
    `fromName` VARCHAR(191) NULL,
    `signature` TEXT NULL,
    `total` INTEGER NOT NULL DEFAULT 0,
    `sent` INTEGER NOT NULL DEFAULT 0,
    `failed` INTEGER NOT NULL DEFAULT 0,
    `skipped` INTEGER NOT NULL DEFAULT 0,
    `replies` INTEGER NOT NULL DEFAULT 0,
    `groupNo` INTEGER NULL,
    `groupScope` VARCHAR(191) NULL,
    `audienceLabel` VARCHAR(191) NULL,
    `createdById` VARCHAR(191) NULL,
    `waInstance` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completedAt` DATETIME(3) NULL,
    PRIMARY KEY (`id`),
    INDEX `Campaign_groupScope_groupNo_idx`(`groupScope`,`groupNo`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `CampaignMessage` (
    `id` VARCHAR(191) NOT NULL,
    `campaignId` VARCHAR(191) NOT NULL,
    `contactId` VARCHAR(191) NULL,
    `to` VARCHAR(191) NOT NULL,
    `toName` VARCHAR(191) NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `error` TEXT NULL,
    `sentAt` DATETIME(3) NULL,
    `repliedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Notification` (
    `id` VARCHAR(191) NOT NULL,
    `type` VARCHAR(191) NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `body` TEXT NULL,
    `read` BOOLEAN NOT NULL DEFAULT FALSE,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Conversation` (
    `id` VARCHAR(191) NOT NULL,
    `contactId` VARCHAR(191) NULL,
    `channel` VARCHAR(191) NOT NULL,
    `identifier` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'OPEN',
    `subject` TEXT NULL,
    `unread` INTEGER NOT NULL DEFAULT 0,
    `lastMessageAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `lastMessagePreview` VARCHAR(191) NOT NULL DEFAULT '',
    `assignedToId` VARCHAR(191) NULL,
    `autoReplied` INTEGER NOT NULL DEFAULT 0,
    `aiHandled` BOOLEAN NOT NULL DEFAULT FALSE,
    `waInstance` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    INDEX `Conversation_status_lastMessageAt_idx`(`status`,`lastMessageAt`),
    UNIQUE INDEX `Conversation_channel_identifier_key`(`channel`,`identifier`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ChatMessage` (
    `id` VARCHAR(191) NOT NULL,
    `conversationId` VARCHAR(191) NOT NULL,
    `direction` VARCHAR(191) NOT NULL,
    `author` VARCHAR(191) NOT NULL DEFAULT 'contact',
    `body` TEXT NOT NULL,
    `mediaUrl` TEXT NULL,
    `mediaMime` VARCHAR(191) NULL,
    `mediaName` VARCHAR(191) NULL,
    `subject` TEXT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'DELIVERED',
    `error` TEXT NULL,
    `viaAi` BOOLEAN NOT NULL DEFAULT FALSE,
    `viaRule` TEXT NULL,
    `externalId` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`),
    INDEX `ChatMessage_conversationId_createdAt_idx`(`conversationId`,`createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `AutoReplyRule` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `channel` VARCHAR(191) NOT NULL DEFAULT 'ALL',
    `matchType` VARCHAR(191) NOT NULL DEFAULT 'CONTAINS_ANY',
    `keywords` VARCHAR(191) NOT NULL DEFAULT '',
    `replyText` TEXT NOT NULL,
    `mediaUrl` TEXT NULL,
    `priority` INTEGER NOT NULL DEFAULT 10,
    `enabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `aiEnhance` BOOLEAN NOT NULL DEFAULT FALSE,
    `hitCount` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ScrapeJob` (
    `id` VARCHAR(191) NOT NULL,
    `businessTypes` VARCHAR(191) NOT NULL DEFAULT '',
    `country` VARCHAR(191) NOT NULL DEFAULT 'India',
    `state` VARCHAR(191) NULL,
    `district` VARCHAR(191) NULL,
    `city` VARCHAR(191) NULL,
    `area` VARCHAR(191) NULL,
    `pincode` VARCHAR(191) NULL,
    `filters` TEXT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'RUNNING',
    `totalFound` INTEGER NOT NULL DEFAULT 0,
    `importedCount` INTEGER NOT NULL DEFAULT 0,
    `provider` VARCHAR(191) NULL,
    `usedSearch` BOOLEAN NOT NULL DEFAULT FALSE,
    `queries` TEXT NULL,
    `results` MEDIUMTEXT NULL,
    `note` TEXT NULL,
    `error` TEXT NULL,
    `scrapedById` VARCHAR(191) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completedAt` DATETIME(3) NULL,
    PRIMARY KEY (`id`),
    INDEX `ScrapeJob_scrapedById_createdAt_idx`(`scrapedById`,`createdAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `HunterConfig` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `enabled` BOOLEAN NOT NULL DEFAULT FALSE,
    `businessTypes` VARCHAR(191) NOT NULL DEFAULT '',
    `country` VARCHAR(191) NOT NULL DEFAULT 'India',
    `state` VARCHAR(191) NULL,
    `city` VARCHAR(191) NULL,
    `area` VARCHAR(191) NULL,
    `pincode` VARCHAR(191) NULL,
    `filters` VARCHAR(191) NULL,
    `intervalMinutes` INTEGER NOT NULL DEFAULT 360,
    `maxLeadsPerRun` INTEGER NOT NULL DEFAULT 10,
    `minScore` INTEGER NOT NULL DEFAULT 60,
    `autoImport` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoEnroll` BOOLEAN NOT NULL DEFAULT TRUE,
    `assignedMemberId` VARCHAR(191) NULL,
    `lastRunAt` DATETIME(3) NULL,
    `nextRunAt` DATETIME(3) NULL,
    `lastFound` INTEGER NOT NULL DEFAULT 0,
    `lastImported` INTEGER NOT NULL DEFAULT 0,
    `totalFound` INTEGER NOT NULL DEFAULT 0,
    `totalImported` INTEGER NOT NULL DEFAULT 0,
    `consecutiveFailures` INTEGER NOT NULL DEFAULT 0,
    `autoPaused` BOOLEAN NOT NULL DEFAULT FALSE,
    `autoRotate` BOOLEAN NOT NULL DEFAULT FALSE,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    INDEX `HunterConfig_enabled_nextRunAt_idx`(`enabled`,`nextRunAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `HunterRun` (
    `id` VARCHAR(191) NOT NULL,
    `configId` VARCHAR(191) NOT NULL,
    `trigger` VARCHAR(191) NOT NULL DEFAULT 'SCHEDULED',
    `status` VARCHAR(191) NOT NULL DEFAULT 'RUNNING',
    `leadsFound` INTEGER NOT NULL DEFAULT 0,
    `leadsImported` INTEGER NOT NULL DEFAULT 0,
    `leadsEnrolled` INTEGER NOT NULL DEFAULT 0,
    `provider` VARCHAR(191) NULL,
    `usedSearch` BOOLEAN NOT NULL DEFAULT FALSE,
    `queries` TEXT NULL,
    `importedNames` TEXT NULL,
    `note` TEXT NULL,
    `error` TEXT NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,
    PRIMARY KEY (`id`),
    INDEX `HunterRun_configId_startedAt_idx`(`configId`,`startedAt`),
    INDEX `HunterRun_status_startedAt_idx`(`status`,`startedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ClientProfile` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `website` VARCHAR(191) NOT NULL,
    `contactName` VARCHAR(191) NULL,
    `contactEmail` VARCHAR(191) NULL,
    `contactPhone` VARCHAR(191) NULL,
    `about` TEXT NULL,
    `businessModel` TEXT NULL,
    `targetAudience` TEXT NULL,
    `icpBusinessTypes` VARCHAR(2000) NOT NULL DEFAULT '',
    `icpLocations` VARCHAR(2000) NOT NULL DEFAULT '',
    `pitchAngle` TEXT NULL,
    `senderName` VARCHAR(191) NULL,
    `emailSubject` TEXT NULL,
    `emailBody` TEXT NULL,
    `waBody` TEXT NULL,
    `mediaUrl` TEXT NULL,
    `scrapeStatus` VARCHAR(191) NOT NULL DEFAULT 'PENDING',
    `scrapeNote` TEXT NULL,
    `lastHuntAt` DATETIME(3) NULL,
    `active` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoHuntEnabled` BOOLEAN NOT NULL DEFAULT FALSE,
    `huntIntervalHours` INTEGER NOT NULL DEFAULT 24,
    `maxProspectsPerHunt` INTEGER NOT NULL DEFAULT 10,
    `minScore` INTEGER NOT NULL DEFAULT 75,
    `autoOutreachEnabled` BOOLEAN NOT NULL DEFAULT FALSE,
    `outreachChannel` VARCHAR(191) NOT NULL DEFAULT 'BOTH',
    `maxOutreachPerDay` INTEGER NOT NULL DEFAULT 10,
    `outreachSentToday` INTEGER NOT NULL DEFAULT 0,
    `outreachDayStamp` VARCHAR(191) NULL,
    `nextHuntAt` DATETIME(3) NULL,
    `consecutiveHuntFailures` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`),
    INDEX `ClientProfile_autoHuntEnabled_nextHuntAt_idx`(`autoHuntEnabled`,`nextHuntAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `ClientHunt` (
    `id` VARCHAR(191) NOT NULL,
    `clientId` VARCHAR(191) NOT NULL,
    `status` VARCHAR(191) NOT NULL DEFAULT 'RUNNING',
    `location` VARCHAR(191) NULL,
    `trigger` VARCHAR(191) NOT NULL DEFAULT 'MANUAL',
    `found` INTEGER NOT NULL DEFAULT 0,
    `imported` INTEGER NOT NULL DEFAULT 0,
    `queries` TEXT NULL,
    `results` MEDIUMTEXT NULL,
    `error` TEXT NULL,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `finishedAt` DATETIME(3) NULL,
    PRIMARY KEY (`id`),
    INDEX `ClientHunt_clientId_startedAt_idx`(`clientId`,`startedAt`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Machine` (
    `id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `category` VARCHAR(191) NOT NULL DEFAULT 'PACKING',
    `description` TEXT NULL,
    `basePrice` DOUBLE NULL,
    `active` BOOLEAN NOT NULL DEFAULT TRUE,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `Settings` (
    `id` VARCHAR(191) NOT NULL DEFAULT 'default',
    `companyName` VARCHAR(191) NOT NULL DEFAULT 'PulseCRM',
    `currency` VARCHAR(191) NOT NULL DEFAULT 'INR',
    `emailSignature` VARCHAR(191) NOT NULL DEFAULT 'Best regards,
Sales Team',
    `waDefaultTemplate` VARCHAR(191) NOT NULL DEFAULT 'Hi {{name}}, I wanted to follow up regarding our conversation. Are you available for a quick chat?',
    `evolutionApiUrl` VARCHAR(191) NOT NULL DEFAULT '',
    `evolutionApiKey` VARCHAR(191) NOT NULL DEFAULT '',
    `evolutionInstance` VARCHAR(191) NOT NULL DEFAULT '',
    `smtpHost` VARCHAR(191) NOT NULL DEFAULT '',
    `smtpPort` INTEGER NOT NULL DEFAULT 587,
    `smtpSecure` BOOLEAN NOT NULL DEFAULT FALSE,
    `smtpUser` VARCHAR(191) NOT NULL DEFAULT '',
    `smtpPass` VARCHAR(191) NOT NULL DEFAULT '',
    `autoOutreachEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoOutreachEmailSubject` VARCHAR(191) NOT NULL DEFAULT 'Arceus India - Packaging Machinery Catalog for {{company}}',
    `autoOutreachEmailBody` VARCHAR(500) NOT NULL DEFAULT 'Hi {{name}},

Thank you for your interest in Arceus India! I have attached our machinery catalog covering filling, packing, sealing and handling machines.

Could you share your requirement (product, pack size and output per minute)? We will send a quotation the same day.

Best regards,
Arceus India Sales Team',
    `autoOutreachWaBody` VARCHAR(191) NOT NULL DEFAULT 'Hi {{name}}, thanks for your enquiry to Arceus India! I have shared our packaging machinery catalog on email. Which machine are you looking for - filling, packing or sealing?',
    `autoOutreachMediaUrl` VARCHAR(191) NOT NULL DEFAULT '',
    `waDelayMinSec` INTEGER NOT NULL DEFAULT 12,
    `waDelayMaxSec` INTEGER NOT NULL DEFAULT 120,
    `emailDelayMinSec` INTEGER NOT NULL DEFAULT 3,
    `emailDelayMaxSec` INTEGER NOT NULL DEFAULT 10,
    `missedFollowUpDays` INTEGER NOT NULL DEFAULT 10,
    `followUpNudgeWaBody` VARCHAR(191) NOT NULL DEFAULT 'Hi {{name}}, we spoke earlier about machinery for {{company}}. Are you still looking? I can share an updated quotation.',
    `followUpNudgeEmailSubject` VARCHAR(191) NOT NULL DEFAULT 'Following up on your machinery enquiry - Arceus India',
    `followUpNudgeEmailBody` VARCHAR(500) NOT NULL DEFAULT 'Hi {{name}},

I wanted to follow up on your enquiry about our machines. Are you still evaluating options for {{company}}? I can prepare an updated quotation with current pricing.

Best regards,
Arceus India Sales Team',
    `notInterestedCooldownDays` INTEGER NOT NULL DEFAULT 10,
    `appBaseUrl` VARCHAR(191) NOT NULL DEFAULT '',
    `indiamartApiKey` VARCHAR(191) NOT NULL DEFAULT '',
    `metaVerifyToken` VARCHAR(191) NOT NULL DEFAULT 'arceus-crm',
    `glmApiKey` VARCHAR(191) NOT NULL DEFAULT '',
    `glmModel` VARCHAR(191) NOT NULL DEFAULT 'glm-4-flash',
    `geminiApiKey` VARCHAR(191) NOT NULL DEFAULT '',
    `nvidiaApiKey` VARCHAR(191) NOT NULL DEFAULT '',
    `openrouterApiKey` VARCHAR(191) NOT NULL DEFAULT '',
    `openrouterModel` VARCHAR(191) NOT NULL DEFAULT '',
    `claudeApiKey` VARCHAR(191) NOT NULL DEFAULT '',
    `claudeModel` VARCHAR(191) NOT NULL DEFAULT 'claude-3-5-haiku-20241022',
    `autoEnrichEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoEnrichPerTick` INTEGER NOT NULL DEFAULT 8,
    `autoTouchEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoTouchDays` INTEGER NOT NULL DEFAULT 4,
    `autoTouchWaBody` VARCHAR(500) NOT NULL DEFAULT 'Hi {{name}}, just checking in! Did you get a chance to see our machinery catalog for {{company}}? If you share your requirement (product, pack size, output per minute) I will send a quotation right away.',
    `autoTouchEmailSubject` VARCHAR(191) NOT NULL DEFAULT 'Quick follow-up on your machinery requirement - {{company}}',
    `autoTouchEmailBody` VARCHAR(500) NOT NULL DEFAULT 'Hi {{name}},

Just floating this back to the top of your inbox. If you are still evaluating packaging machinery for {{company}}, share your requirement (product, pack size and output per minute) and I will send an updated quotation the same day.

Best regards,
Sales Team',
    `dailyDigestEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `lastDigestDate` VARCHAR(191) NOT NULL DEFAULT '',
    `aiAgentsAutoRun` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoIntentEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoDealEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoReapproachEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoReapproachEmailSubject` VARCHAR(191) NOT NULL DEFAULT 'Still here if you need us - {{company}}',
    `autoReapproachEmailBody` VARCHAR(500) NOT NULL DEFAULT 'Hi {{name}},

A while back we spoke about machinery for {{company}} and you had put it on hold. No pressure at all - if the requirement has come back (new product line, higher output, replacing an old machine), just reply with the product and pack size and I will send a fresh quotation the same day.

Best regards,
Sales Team',
    `lastMaintenanceDate` VARCHAR(191) NOT NULL DEFAULT '',
    `autoReplyEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoReplyAiEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `autoReplyGreeting` VARCHAR(191) NOT NULL DEFAULT 'Hi {{name}}! Thanks for messaging Arceus India. Our team will join this chat in a moment. Meanwhile, tell me which machine you are looking for - filling, packing or sealing?',
    `autoReplyAwayBody` VARCHAR(191) NOT NULL DEFAULT 'Hi {{name}}, thanks for your message! Our office is closed right now (9 AM - 7 PM IST). I have noted your enquiry and our team will reply first thing tomorrow.',
    `businessHoursEnabled` BOOLEAN NOT NULL DEFAULT FALSE,
    `businessHoursStart` INTEGER NOT NULL DEFAULT 9,
    `businessHoursEnd` INTEGER NOT NULL DEFAULT 19,
    `autoReplyCooldownMin` INTEGER NOT NULL DEFAULT 30,
    `aiReplyPersona` VARCHAR(500) NOT NULL DEFAULT 'You are a friendly Indian sales rep at Arceus India (industrial packaging & filling machinery). Reply in simple English with a warm tone, max 3 short sentences. Understand Hinglish and reply in the same language the customer used. Ask one clarifying question about their requirement (product, pack size, output per minute). Never invent prices or delivery dates - say the team will share a quotation.',
    `notifyOnAutoReply` BOOLEAN NOT NULL DEFAULT TRUE,
    `sendWindowEnabled` BOOLEAN NOT NULL DEFAULT TRUE,
    `sendWindowStartHour` INTEGER NOT NULL DEFAULT 9,
    `sendWindowEndHour` INTEGER NOT NULL DEFAULT 21,
    `autopilotPaused` BOOLEAN NOT NULL DEFAULT FALSE,
    `lastBackupDate` VARCHAR(191) NOT NULL DEFAULT '',
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `Contact` ADD CONSTRAINT `Contact_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Contact` ADD CONSTRAINT `Contact_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `ClientProfile`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Deal` ADD CONSTRAINT `Deal_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `Contact`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Deal` ADD CONSTRAINT `Deal_machineId_fkey` FOREIGN KEY (`machineId`) REFERENCES `Machine`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Deal` ADD CONSTRAINT `Deal_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `FollowUp` ADD CONSTRAINT `FollowUp_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `Contact`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `FollowUp` ADD CONSTRAINT `FollowUp_dealId_fkey` FOREIGN KEY (`dealId`) REFERENCES `Deal`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `FollowUp` ADD CONSTRAINT `FollowUp_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Activity` ADD CONSTRAINT `Activity_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `Contact`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `Activity` ADD CONSTRAINT `Activity_dealId_fkey` FOREIGN KEY (`dealId`) REFERENCES `Deal`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `Activity` ADD CONSTRAINT `Activity_userId_fkey` FOREIGN KEY (`userId`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `WhatsAppLog` ADD CONSTRAINT `WhatsAppLog_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `Contact`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `WhatsAppLog` ADD CONSTRAINT `WhatsAppLog_dealId_fkey` FOREIGN KEY (`dealId`) REFERENCES `Deal`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `WhatsAppLog` ADD CONSTRAINT `WhatsAppLog_sentById_fkey` FOREIGN KEY (`sentById`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `EmailLog` ADD CONSTRAINT `EmailLog_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `Contact`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `EmailLog` ADD CONSTRAINT `EmailLog_dealId_fkey` FOREIGN KEY (`dealId`) REFERENCES `Deal`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `EmailLog` ADD CONSTRAINT `EmailLog_sentById_fkey` FOREIGN KEY (`sentById`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `AiChatMessage` ADD CONSTRAINT `AiChatMessage_agentId_fkey` FOREIGN KEY (`agentId`) REFERENCES `AiAgent`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Campaign` ADD CONSTRAINT `Campaign_createdById_fkey` FOREIGN KEY (`createdById`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `CampaignMessage` ADD CONSTRAINT `CampaignMessage_campaignId_fkey` FOREIGN KEY (`campaignId`) REFERENCES `Campaign`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `CampaignMessage` ADD CONSTRAINT `CampaignMessage_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `Contact`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Conversation` ADD CONSTRAINT `Conversation_contactId_fkey` FOREIGN KEY (`contactId`) REFERENCES `Contact`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `Conversation` ADD CONSTRAINT `Conversation_assignedToId_fkey` FOREIGN KEY (`assignedToId`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `ChatMessage` ADD CONSTRAINT `ChatMessage_conversationId_fkey` FOREIGN KEY (`conversationId`) REFERENCES `Conversation`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ScrapeJob` ADD CONSTRAINT `ScrapeJob_scrapedById_fkey` FOREIGN KEY (`scrapedById`) REFERENCES `TeamMember`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE `HunterRun` ADD CONSTRAINT `HunterRun_configId_fkey` FOREIGN KEY (`configId`) REFERENCES `HunterConfig`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE `ClientHunt` ADD CONSTRAINT `ClientHunt_clientId_fkey` FOREIGN KEY (`clientId`) REFERENCES `ClientProfile`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

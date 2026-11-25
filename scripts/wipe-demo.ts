/**
 * Wipe ALL demo/test data from the CRM database, leaving the product itself
 * (machines catalog, AI team agents, auto-reply rules, settings) untouched.
 * Bootstraps a single admin member so the app stays fully usable.
 *
 * Run: bun run scripts/wipe-demo.ts
 */
import { PrismaClient } from "@prisma/client";
import { unlinkSync, existsSync } from "fs";
import path from "path";

const db = new PrismaClient();

async function main() {
  console.log("Wiping demo data...");

  // children first, parents last (safe referential order)
  const chatMsgs = await db.chatMessage.deleteMany({});
  const convos = await db.conversation.deleteMany({});
  const campMsgs = await db.campaignMessage.deleteMany({});
  const camps = await db.campaign.deleteMany({});
  const acts = await db.activity.deleteMany({});
  const waLogs = await db.whatsAppLog.deleteMany({});
  const mailLogs = await db.emailLog.deleteMany({});
  const fus = await db.followUp.deleteMany({});
  const deals = await db.deal.deleteMany({});
  const contacts = await db.contact.deleteMany({});
  const hRuns = await db.hunterRun.deleteMany({});
  const hCfgs = await db.hunterConfig.deleteMany({});
  const sJobs = await db.scrapeJob.deleteMany({});
  const media = await db.mediaAsset.deleteMany({});
  const aiMsgs = await db.aiChatMessage.deleteMany({});
  const notifs = await db.notification.deleteMany({});

  // media files on disk
  const uploadsDir = path.join(process.cwd(), "public", "uploads");
  let filesRemoved = 0;
  for (const m of [
    "mwl3hvoq-zwjawp-catalog.pdf",
    "mwl3mf9x-rza76d-catalog.pdf",
    "mwl3n0c4-8boojn-catalog.pdf",
  ]) {
    const p = path.join(uploadsDir, m);
    if (existsSync(p)) {
      try {
        unlinkSync(p);
        filesRemoved++;
      } catch {
        /* ignore */
      }
    }
  }

  // demo team members (pulsecrm.app seed people)
  const members = await db.teamMember.deleteMany({});

  // bootstrap one clean admin so the CRM is immediately usable
  const admin = await db.teamMember.create({
    data: {
      name: "Arceus Admin",
      email: "admin@arceusind.com",
      role: "ADMIN",
      color: "#10b981",
      phone: "",
    },
  });

  console.log("Deleted:", {
    chatMessages: chatMsgs.count,
    conversations: convos.count,
    campaignMessages: campMsgs.count,
    campaigns: camps.count,
    activities: acts.count,
    whatsappLogs: waLogs.count,
    emailLogs: mailLogs.count,
    followUps: fus.count,
    deals: deals.count,
    contacts: contacts.count,
    hunterRuns: hRuns.count,
    hunterConfigs: hCfgs.count,
    scrapeJobs: sJobs.count,
    mediaAssets: media.count,
    aiChatMessages: aiMsgs.count,
    notifications: notifs.count,
    teamMembers: members.count,
    uploadFiles: filesRemoved,
  });

  // kept (product data): machines, aiAgents, autoReplyRules, settings
  const kept = {
    machines: await db.machine.count(),
    aiAgents: await db.aiAgent.count(),
    autoReplyRules: await db.autoReplyRule.count(),
    teamMembers: await db.teamMember.count(),
    contacts: await db.contact.count(),
  };
  console.log("Kept:", kept);
  console.log("Bootstrap admin:", admin.email);

  await db.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

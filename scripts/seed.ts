/**
 * Seed script for PulseCRM demo data.
 * Run: bun run scripts/seed.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

function daysFromNow(days: number, hour = 10, minute = 0) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, minute, 0, 0);
  return d;
}

async function main() {
  console.log("Seeding PulseCRM demo data...");

  // wipe
  await db.activity.deleteMany();
  await db.whatsAppLog.deleteMany();
  await db.emailLog.deleteMany();
  await db.followUp.deleteMany();
  await db.deal.deleteMany();
  await db.contact.deleteMany();
  await db.teamMember.deleteMany();
  await db.settings.deleteMany();

  const team = await Promise.all([
    db.teamMember.create({
      data: { name: "Aarav Sharma", email: "aarav@pulsecrm.app", role: "ADMIN", color: "#10b981", phone: "+91 98200 11223" },
    }),
    db.teamMember.create({
      data: { name: "Priya Patel", email: "priya@pulsecrm.app", role: "MANAGER", color: "#f59e0b", phone: "+91 98200 44556" },
    }),
    db.teamMember.create({
      data: { name: "Rohan Mehta", email: "rohan@pulsecrm.app", role: "REP", color: "#8b5cf6", phone: "+91 98200 77889" },
    }),
    db.teamMember.create({
      data: { name: "Sneha Iyer", email: "sneha@pulsecrm.app", role: "REP", color: "#ec4899", phone: "+91 98200 99112" },
    }),
  ]);
  const [aarav, priya, rohan, sneha] = team;

  await db.settings.create({
    data: {
      id: "default",
      companyName: "PulseCRM Demo",
      currency: "INR",
      emailSignature: "Best regards,\nPulseCRM Sales Team\nsales@pulsecrm.app",
      waDefaultTemplate: "Hi {{name}}, I wanted to follow up regarding our conversation. Are you available for a quick chat?",
    },
  });

  const contactData = [
    { name: "Vikram Singh", email: "vikram@brightkitchen.in", phone: "+919811122334", company: "Bright Kitchen Appliances", position: "Owner", source: "GOOGLE_MAPS", status: "QUALIFIED", city: "Mumbai", address: "Shop 12, Andheri West", website: "brightkitchen.in", rating: 4, score: 78, tags: "hot,retail", assignedToId: priya.id, notes: "Wants POS + inventory bundle. Visited store last week." },
    { name: "Anjali Desai", email: "anjali@wellnessfit.co", phone: "+919822233445", company: "WellnessFit Studio", position: "Founder", source: "REFERRAL", status: "CONTACTED", city: "Pune", address: "Baner Road", website: "wellnessfit.co", rating: 5, score: 85, tags: "fitness,referral", assignedToId: sneha.id, notes: "Referred by Rohan's cousin. Interested in annual plan." },
    { name: "Karan Malhotra", email: "karan@urbanconstr.com", phone: "+919833344556", company: "Urban Construction Co", position: "Purchase Head", source: "GOOGLE_MAPS", status: "CONTACTED", city: "Delhi", address: "Connaught Place", website: "urbanconstr.com", rating: 3, score: 60, tags: "b2b,construction", assignedToId: rohan.id, notes: "Needs bulk pricing for 3 sites." },
    { name: "Meera Nair", email: "meera@spicehaven.in", phone: "+919844455667", company: "Spice Haven Restaurant", position: "Owner", source: "GOOGLE_MAPS", status: "QUALIFIED", city: "Kochi", address: "Marine Drive", rating: 4, score: 72, tags: "restaurant,fnb", assignedToId: priya.id },
    { name: "Rahul Verma", email: "rahul@techsphere.io", phone: "+919855566778", company: "TechSphere Solutions", position: "CTO", source: "WEBSITE", status: "NEW", city: "Bengaluru", website: "techsphere.io", rating: 4, score: 65, tags: "saas,inbound", assignedToId: aarav.id },
    { name: "Pooja Gupta", email: "pooja@glamorbit.com", phone: "+919866677889", company: "Glam Orbit Beauty", position: "Marketing Director", source: "CAMPAIGN", status: "CONTACTED", city: "Jaipur", rating: 3, score: 55, tags: "beauty,ads", assignedToId: sneha.id },
    { name: "Arjun Reddy", email: "arjun@medpluscare.in", phone: "+919877788990", company: "MedPlus Care", position: "Admin Manager", source: "MANUAL", status: "QUALIFIED", city: "Hyderabad", rating: 5, score: 90, tags: "healthcare,hot", assignedToId: rohan.id, notes: "Requested demo twice. Budget approved for 50 licenses." },
    { name: "Ishita Bose", email: "ishita@craftnest.co", phone: "+919888899001", company: "CraftNest Handicrafts", position: "Co-founder", source: "WHATSAPP", status: "CUSTOMER", city: "Kolkata", rating: 4, score: 88, tags: "ecommerce,won", assignedToId: priya.id, notes: "Closed last month. Upsell opportunity for logistics module." },
    { name: "Suresh Kumar", email: "suresh@autofleet.in", phone: "+919899900112", company: "AutoFleet Rentals", position: "Operations Head", source: "GOOGLE_MAPS", status: "LOST", city: "Chennai", rating: 2, score: 30, tags: "automobile", assignedToId: rohan.id, notes: "Went with competitor due to pricing." },
    { name: "Divya Joshi", email: "divya@littlebookstore.in", phone: "+919811133445", company: "Little Bookstore", position: "Owner", source: "MANUAL", status: "NEW", city: "Ahmedabad", rating: 3, score: 45, tags: "retail", assignedToId: sneha.id },
    { name: "Farhan Ali", email: "farhan@skylinerealty.com", phone: "+919822244556", company: "Skyline Realty", position: "Sales Director", source: "REFERRAL", status: "CONTACTED", city: "Mumbai", rating: 4, score: 70, tags: "realty,referral", assignedToId: aarav.id },
    { name: "Nikita Kapoor", email: "nikita@bloomkids.in", phone: "+919833355667", company: "BloomKids Preschool", position: "Principal", source: "WEBSITE", status: "NEW", city: "Lucknow", rating: 3, score: 50, tags: "education", assignedToId: priya.id },
    { name: "Harsh Trivedi", email: "harsh@greencode.dev", phone: "+919844466778", company: "GreenCode Software", position: "Founder", source: "CAMPAIGN", status: "CONTACTED", city: "Indore", rating: 4, score: 68, tags: "tech,ads", assignedToId: aarav.id },
    { name: "Lakshmi Rao", email: "lakshmi@silkroute.in", phone: "+919855577889", company: "Silk Route Textiles", position: "Owner", source: "GOOGLE_MAPS", status: "QUALIFIED", city: "Surat", rating: 5, score: 82, tags: "textile,hot", assignedToId: rohan.id, notes: "Wants WhatsApp ordering flow. Very responsive on WhatsApp." },
  ];

  const contacts = await Promise.all(
    contactData.map((c) => db.contact.create({ data: { ...c, tags: c.tags ?? "" } }))
  );
  const [vikram, anjali, karan, meera, rahul, pooja, arjun, ishita, suresh, divya, farhan, nikita, harsh, lakshmi] = contacts;

  const dealData = [
    { title: "Bright Kitchen - POS + Inventory Bundle", value: 245000, stage: "PROPOSAL", probability: 55, contactId: vikram.id, assignedToId: priya.id, expectedCloseDate: daysFromNow(18) },
    { title: "WellnessFit - Annual Membership Platform", value: 180000, stage: "NEGOTIATION", probability: 75, contactId: anjali.id, assignedToId: sneha.id, expectedCloseDate: daysFromNow(10) },
    { title: "Urban Construction - 3-Site License", value: 620000, stage: "QUALIFIED", probability: 40, contactId: karan.id, assignedToId: rohan.id, expectedCloseDate: daysFromNow(30) },
    { title: "MedPlus Care - 50 Licenses", value: 500000, stage: "NEGOTIATION", probability: 80, contactId: arjun.id, assignedToId: rohan.id, expectedCloseDate: daysFromNow(7) },
    { title: "Silk Route - WhatsApp Ordering Flow", value: 150000, stage: "NEW", probability: 20, contactId: lakshmi.id, assignedToId: rohan.id, expectedCloseDate: daysFromNow(35) },
    { title: "Skyline Realty - Lead Automation", value: 320000, stage: "PROPOSAL", probability: 50, contactId: farhan.id, assignedToId: aarav.id, expectedCloseDate: daysFromNow(21) },
    { title: "CraftNest - Logistics Module Upsell", value: 95000, stage: "WON", probability: 100, contactId: ishita.id, assignedToId: priya.id, expectedCloseDate: daysFromNow(-4), closedAt: daysFromNow(-4) },
    { title: "AutoFleet - Fleet Management Suite", value: 410000, stage: "LOST", probability: 0, contactId: suresh.id, assignedToId: rohan.id, expectedCloseDate: daysFromNow(-9), closedAt: daysFromNow(-9), notes: "Lost on price to competitor." },
    { title: "GreenCode - Dev Team Seats", value: 128000, stage: "QUALIFIED", probability: 35, contactId: harsh.id, assignedToId: aarav.id, expectedCloseDate: daysFromNow(28) },
    { title: "Spice Haven - Table Booking System", value: 84000, stage: "NEW", probability: 25, contactId: meera.id, assignedToId: priya.id, expectedCloseDate: daysFromNow(40) },
  ];

  const deals = await Promise.all(
    dealData.map((d) => db.deal.create({ data: { ...d, notes: d.notes ?? "" } }))
  );
  const d1 = deals[0];
  const d4 = deals[3];
  const d6 = deals[5];

  await Promise.all([
    db.followUp.create({ data: { title: "Call Vikram about POS bundle pricing", type: "CALL", dueDate: daysFromNow(0, 11, 30), priority: "HIGH", contactId: vikram.id, dealId: d1.id, assignedToId: priya.id, description: "Share final quote with 5% festival discount." } }),
    db.followUp.create({ data: { title: "Send MedPlus demo invite", type: "EMAIL", dueDate: daysFromNow(0, 15, 0), priority: "HIGH", contactId: arjun.id, dealId: d4.id, assignedToId: rohan.id, description: "Demo link + onboarding deck." } }),
    db.followUp.create({ data: { title: "WhatsApp follow-up with Lakshmi", type: "WHATSAPP", dueDate: daysFromNow(0, 17, 0), priority: "MEDIUM", contactId: lakshmi.id, assignedToId: rohan.id } }),
    db.followUp.create({ data: { title: "Negotiation call - WellnessFit annual plan", type: "MEETING", dueDate: daysFromNow(1, 12, 0), priority: "HIGH", contactId: anjali.id, assignedToId: sneha.id, description: "Zoom call with founder. Discuss 10% early-bird." } }),
    db.followUp.create({ data: { title: "Overdue: bulk pricing sheet for Urban Construction", type: "EMAIL", dueDate: daysFromNow(-2, 10, 0), priority: "HIGH", contactId: karan.id, assignedToId: rohan.id, description: "Requested twice already - send today!" } }),
    db.followUp.create({ data: { title: "Follow up on TechSphere website enquiry", type: "CALL", dueDate: daysFromNow(-1, 16, 0), priority: "MEDIUM", contactId: rahul.id, assignedToId: aarav.id } }),
    db.followUp.create({ data: { title: "Onboarding check-in call - CraftNest", type: "CALL", dueDate: daysFromNow(3, 11, 0), priority: "MEDIUM", contactId: ishita.id, assignedToId: priya.id } }),
    db.followUp.create({ data: { title: "Quarterly review meeting prep", type: "TASK", dueDate: daysFromNow(5, 10, 0), priority: "LOW", assignedToId: aarav.id } }),
    db.followUp.create({ data: { title: "Send proposal to Skyline Realty", type: "EMAIL", dueDate: daysFromNow(2, 14, 0), priority: "HIGH", contactId: farhan.id, dealId: d6.id, assignedToId: aarav.id } }),
    db.followUp.create({ data: { title: "Intro WhatsApp message to BloomKids", type: "WHATSAPP", dueDate: daysFromNow(1, 18, 30), priority: "LOW", contactId: nikita.id, assignedToId: priya.id } }),
    db.followUp.create({ data: { title: "Completed: Welcome email to Glam Orbit", type: "EMAIL", dueDate: daysFromNow(-6, 12, 0), priority: "MEDIUM", status: "COMPLETED", contactId: pooja.id, assignedToId: sneha.id, completedAt: daysFromNow(-6, 13, 0) } }),
    db.followUp.create({ data: { title: "Completed: Demo call with Silk Route", type: "MEETING", dueDate: daysFromNow(-8, 11, 0), priority: "HIGH", status: "COMPLETED", contactId: lakshmi.id, assignedToId: rohan.id, completedAt: daysFromNow(-8, 11, 45) } }),
  ]);

  const act = (type: string, content: string, contactId?: string, dealId?: string, userId?: string, days = -1, hour = 10) =>
    db.activity.create({ data: { type, content, contactId, dealId, userId, createdAt: daysFromNow(days, hour) } });

  await Promise.all([
    act("CREATED", "Lead added from Google Maps scrape - Bright Kitchen Appliances", vikram.id, undefined, priya.id, -12),
    act("CALL", "Intro call done. Very interested in POS + inventory.", vikram.id, undefined, priya.id, -8),
    act("STAGE_CHANGE", "Deal moved to PROPOSAL - Bright Kitchen - POS + Inventory Bundle", vikram.id, d1.id, priya.id, -5),
    act("EMAIL", "Sent pricing proposal PDF to vikram@brightkitchen.in", vikram.id, d1.id, priya.id, -4),
    act("WHATSAPP", "Shared catalog link on WhatsApp", lakshmi.id, undefined, rohan.id, -3),
    act("MEETING", "Demo call with founder. Wants WhatsApp ordering flow.", lakshmi.id, undefined, rohan.id, -6),
    act("NOTE", "Budget approved for 50 licenses. Decision by next Friday.", arjun.id, d4.id, rohan.id, -2),
    act("CREATED", "Lead captured from website contact form - TechSphere", rahul.id, undefined, aarav.id, -7),
    act("STATUS_CHANGE", "Lead status changed to CUSTOMER - CraftNest Handicrafts", ishita.id, undefined, priya.id, -20),
    act("NOTE", "Went with competitor - price sensitive.", suresh.id, undefined, rohan.id, -9),
  ]);

  await Promise.all([
    db.emailLog.create({ data: { toEmail: "vikram@brightkitchen.in", subject: "PulseCRM Proposal - Bright Kitchen", body: "Hi Vikram, attaching our proposal for the POS + Inventory bundle...", status: "SENT", contactId: vikram.id, dealId: d1.id, sentById: priya.id, createdAt: daysFromNow(-4, 12) } }),
    db.emailLog.create({ data: { toEmail: "pooja@glamorbit.com", subject: "Welcome to PulseCRM!", body: "Hi Pooja, thanks for your interest in PulseCRM...", status: "SENT", contactId: pooja.id, sentById: sneha.id, createdAt: daysFromNow(-6, 13) } }),
    db.emailLog.create({ data: { toEmail: "karan@urbanconstr.com", subject: "Bulk pricing request", body: "Hi Karan, sharing the bulk pricing sheet you requested...", status: "SENT", contactId: karan.id, sentById: rohan.id, createdAt: daysFromNow(-2, 9) } }),
  ]);

  await Promise.all([
    db.whatsAppLog.create({ data: { toPhone: "+919855577889", message: "Hi Lakshmi! Sharing our catalog: https://pulsecrm.app/catalog", status: "READ", contactId: lakshmi.id, sentById: rohan.id, createdAt: daysFromNow(-3, 15) } }),
    db.whatsAppLog.create({ data: { toPhone: "+919811122334", message: "Hi Vikram, quick reminder about our call tomorrow.", status: "DELIVERED", contactId: vikram.id, sentById: priya.id, createdAt: daysFromNow(-1, 18) } }),
    db.whatsAppLog.create({ data: { toPhone: "+919888899001", message: "Thank you for choosing PulseCRM, Ishita!", status: "READ", contactId: ishita.id, sentById: priya.id, createdAt: daysFromNow(-20, 11) } }),
  ]);

  console.log("Seeded:", {
    team: team.length,
    contacts: contacts.length,
    deals: deals.length,
  });
  await db.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

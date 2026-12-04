/**
 * Seed script for Arceus CRM demo data.
 * Run: npx tsx scripts/seed.ts (or bun run scripts/seed.ts)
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
  console.log("Seeding Arceus CRM demo data...");

  // Wipe in dependency order
  await db.activity.deleteMany();
  await db.whatsAppLog.deleteMany();
  await db.emailLog.deleteMany();
  await db.followUp.deleteMany();
  await db.deal.deleteMany();
  await db.machine.deleteMany();
  await db.autoReplyRule.deleteMany();
  await db.contact.deleteMany();
  await db.teamMember.deleteMany();
  await db.settings.deleteMany();

  const team = await Promise.all([
    db.teamMember.create({
      data: { name: "Aarav Sharma", email: "aarav@arceus.in", role: "ADMIN", color: "#10b981", phone: "+91 98200 11223" },
    }),
    db.teamMember.create({
      data: { name: "Priya Patel", email: "priya@arceus.in", role: "MANAGER", color: "#f59e0b", phone: "+91 98200 44556" },
    }),
    db.teamMember.create({
      data: { name: "Rohan Mehta", email: "rohan@arceus.in", role: "REP", color: "#8b5cf6", phone: "+91 98200 77889" },
    }),
    db.teamMember.create({
      data: { name: "Sneha Iyer", email: "sneha@arceus.in", role: "REP", color: "#ec4899", phone: "+91 98200 99112" },
    }),
  ]);
  const [aarav, priya, rohan, sneha] = team;

  await db.settings.create({
    data: {
      id: "default",
      companyName: "Arceus India",
      currency: "INR",
      emailSignature: "Best regards,\nArceus India Sales Team\nsales@arceus.in",
      waDefaultTemplate: "Hi {{name}}, following up regarding your machinery enquiry with Arceus India. Shall we schedule a quick call?",
    },
  });

  const machines = await Promise.all([
    db.machine.create({
      data: {
        name: "Multi-Head Pouch Packing Machine",
        category: "PACKING",
        description: "Automatic high-speed FFS pouch packing machine for snacks, grains, and spices.",
        basePrice: 485000,
      },
    }),
    db.machine.create({
      data: {
        name: "Servo Auger Powder Filler",
        category: "FILLING",
        description: "Precision stainless steel powder filling machine for pharma, food, and cosmetic jars.",
        basePrice: 320000,
      },
    }),
    db.machine.create({
      data: {
        name: "Liquid Bottle Filling & Capping Line",
        category: "FILLING",
        description: "4-head volumetric liquid filler with rotary capper for beverages and oils.",
        basePrice: 640000,
      },
    }),
    db.machine.create({
      data: {
        name: "Inclined Bucket Conveyor",
        category: "HANDLING",
        description: "Food-grade SS304 Z-type bucket elevator for automated feeding.",
        basePrice: 145000,
      },
    }),
  ]);
  const [pouchPacker, augerFiller, liquidLine, conveyor] = machines;

  await Promise.all([
    db.autoReplyRule.create({
      data: {
        name: "Price & Quotation Enquiry",
        channel: "ALL",
        matchType: "CONTAINS_ANY",
        keywords: "price,quote,quotation,cost,rate,budget",
        replyText: "Hi {{name}}, thanks for asking! Our team will share a detailed quotation shortly. Could you share your target output (kg/hr or pouches/min)?",
        priority: 10,
      },
    }),
    db.autoReplyRule.create({
      data: {
        name: "Catalog Request",
        channel: "WHATSAPP",
        matchType: "CONTAINS_ANY",
        keywords: "catalog,brochure,catalogue,spec,specification",
        replyText: "Hi {{name}}, please let us know which machine category you need (Packing, Filling, or Handling) and we will send the technical brochure right away!",
        priority: 20,
      },
    }),
  ]);

  const contactData = [
    { name: "Vikram Singh", email: "vikram@brightfoods.in", phone: "+919811122334", company: "Bright Foods Pvt Ltd", position: "Plant Director", source: "INDIA_MART", status: "QUALIFIED", city: "Mumbai", address: "Plot 12, MIDC Andheri", website: "brightfoods.in", rating: 5, score: 86, machineInterest: "Multi-Head Pouch Packing Machine", tags: "hot,snacks", assignedToId: priya.id, notes: "Wants 2 pouch packing lines for namkeen plant." },
    { name: "Anjali Desai", email: "anjali@pureherbs.co", phone: "+919822233445", company: "PureHerbs Formulations", position: "Founder", source: "REFERRAL", status: "CONTACTED", city: "Pune", address: "Bhosari MIDC", website: "pureherbs.co", rating: 5, score: 85, machineInterest: "Servo Auger Powder Filler", tags: "pharma,referral", assignedToId: sneha.id, notes: "Needs GMP SS316 powder filler." },
    { name: "Karan Malhotra", email: "karan@urbanbeverages.com", phone: "+919833344556", company: "Urban Beverages Co", position: "Purchase Head", source: "GOOGLE_MAPS", status: "CONTACTED", city: "Delhi", address: "Okhla Phase II", website: "urbanbeverages.com", rating: 4, score: 72, machineInterest: "Liquid Bottle Filling & Capping Line", tags: "beverage,b2b", assignedToId: rohan.id, notes: "Needs 60 BPM bottling line." },
    { name: "Meera Nair", email: "meera@spicehaven.in", phone: "+919844455667", company: "Spice Haven Exports", position: "Owner", source: "GOOGLE_MAPS", status: "QUALIFIED", city: "Kochi", address: "KINFRA Park", rating: 4, score: 78, machineInterest: "Multi-Head Pouch Packing Machine", tags: "spices,export", assignedToId: priya.id },
    { name: "Rahul Verma", email: "rahul@nutricare.io", phone: "+919855566778", company: "NutriCare Supplements", position: "COO", source: "WEBSITE", status: "NEW", city: "Bengaluru", website: "nutricare.io", rating: 4, score: 65, machineInterest: "Servo Auger Powder Filler", tags: "nutra,inbound", assignedToId: aarav.id },
    { name: "Pooja Gupta", email: "pooja@glamorbit.com", phone: "+919866677889", company: "Glam Orbit Cosmetics", position: "Operations Lead", source: "CAMPAIGN", status: "CONTACTED", city: "Jaipur", rating: 3, score: 58, machineInterest: "Liquid Bottle Filling & Capping Line", tags: "cosmetics,ads", assignedToId: sneha.id },
    { name: "Arjun Reddy", email: "arjun@medpluspharma.in", phone: "+919877788990", company: "MedPlus Pharma", position: "Plant Manager", source: "TRADE_FAIR", status: "QUALIFIED", city: "Hyderabad", rating: 5, score: 92, machineInterest: "Servo Auger Powder Filler", tags: "pharma,hot", assignedToId: rohan.id, notes: "Requested factory trial. Capex approved." },
    { name: "Ishita Bose", email: "ishita@crafttea.co", phone: "+919888899001", company: "CraftTea Estates", position: "Co-founder", source: "WHATSAPP", status: "CUSTOMER", city: "Kolkata", rating: 5, score: 90, machineInterest: "Inclined Bucket Conveyor", tags: "tea,won", assignedToId: priya.id, notes: "Installed last month. Interested in secondary packer." },
    { name: "Suresh Kumar", email: "suresh@autofleetlubes.in", phone: "+919899900112", company: "AutoFleet Lubes", position: "Operations Head", source: "GOOGLE_MAPS", status: "LOST", city: "Chennai", rating: 2, score: 30, machineInterest: "Liquid Bottle Filling & Capping Line", tags: "oil", assignedToId: rohan.id, notes: "Went with local vendor on price." },
    { name: "Divya Joshi", email: "divya@desigrains.in", phone: "+919811133445", company: "Desi Grains Mill", position: "Owner", source: "MANUAL", status: "NEW", city: "Ahmedabad", rating: 3, score: 52, machineInterest: "Inclined Bucket Conveyor", tags: "grains", assignedToId: sneha.id },
    { name: "Farhan Ali", email: "farhan@skylineroasters.com", phone: "+919822244556", company: "Skyline Coffee Roasters", position: "Director", source: "REFERRAL", status: "CONTACTED", city: "Mumbai", rating: 4, score: 74, machineInterest: "Multi-Head Pouch Packing Machine", tags: "coffee,referral", assignedToId: aarav.id },
    { name: "Nikita Kapoor", email: "nikita@bloomnaturals.in", phone: "+919833355667", company: "Bloom Naturals", position: "Founder", source: "WEBSITE", status: "NEW", city: "Lucknow", rating: 3, score: 54, machineInterest: "Liquid Bottle Filling & Capping Line", tags: "fmcg", assignedToId: priya.id },
    { name: "Harsh Trivedi", email: "harsh@greenchem.dev", phone: "+919844466778", company: "GreenChem Agro", position: "MD", source: "CAMPAIGN", status: "CONTACTED", city: "Indore", rating: 4, score: 70, machineInterest: "Servo Auger Powder Filler", tags: "agro,ads", assignedToId: aarav.id },
    { name: "Lakshmi Rao", email: "lakshmi@silkoils.in", phone: "+919855577889", company: "Silk Cold-Pressed Oils", position: "Owner", source: "GOOGLE_MAPS", status: "QUALIFIED", city: "Surat", rating: 5, score: 84, machineInterest: "Liquid Bottle Filling & Capping Line", tags: "edible-oil,hot", assignedToId: rohan.id, notes: "Very responsive on WhatsApp." },
  ];

  const contacts = await Promise.all(
    contactData.map((c) => db.contact.create({ data: { ...c, tags: c.tags ?? "" } }))
  );
  const [vikram, anjali, karan, meera, rahul, pooja, arjun, ishita, suresh, _divya, farhan, nikita, harsh, lakshmi] = contacts;
  void _divya;

  const dealData = [
    { title: "Bright Foods - 2x Pouch Packing Line", value: 970000, stage: "QUOTATION", probability: 55, contactId: vikram.id, machineId: pouchPacker.id, quantity: 2, quoteNumber: "ARC-2026-0101", assignedToId: priya.id, expectedCloseDate: daysFromNow(18) },
    { title: "PureHerbs - GMP Powder Filler", value: 340000, stage: "NEGOTIATION", probability: 75, contactId: anjali.id, machineId: augerFiller.id, quantity: 1, quoteNumber: "ARC-2026-0102", assignedToId: sneha.id, expectedCloseDate: daysFromNow(10) },
    { title: "Urban Beverages - 60 BPM Bottling Line", value: 640000, stage: "REQUIREMENT", probability: 35, contactId: karan.id, machineId: liquidLine.id, quantity: 1, assignedToId: rohan.id, expectedCloseDate: daysFromNow(30) },
    { title: "MedPlus Pharma - Auger Filler + Conveyor", value: 465000, stage: "PO_ADVANCE", probability: 85, contactId: arjun.id, machineId: augerFiller.id, quantity: 1, quoteNumber: "ARC-2026-0098", assignedToId: rohan.id, expectedCloseDate: daysFromNow(7) },
    { title: "Silk Oils - Edible Oil Bottling Line", value: 640000, stage: "NEW_ENQUIRY", probability: 20, contactId: lakshmi.id, machineId: liquidLine.id, quantity: 1, assignedToId: rohan.id, expectedCloseDate: daysFromNow(35) },
    { title: "Skyline Roasters - Coffee Pouch Packer", value: 485000, stage: "MANUFACTURING", probability: 90, contactId: farhan.id, machineId: pouchPacker.id, quantity: 1, quoteNumber: "ARC-2026-0084", assignedToId: aarav.id, expectedCloseDate: daysFromNow(14) },
    { title: "CraftTea - Z-Bucket Conveyor", value: 145000, stage: "WON", probability: 100, contactId: ishita.id, machineId: conveyor.id, quantity: 1, quoteNumber: "ARC-2026-0071", assignedToId: priya.id, expectedCloseDate: daysFromNow(-4), closedAt: daysFromNow(-4) },
    { title: "AutoFleet - Oil Filling Line", value: 640000, stage: "LOST", probability: 0, contactId: suresh.id, machineId: liquidLine.id, quantity: 1, assignedToId: rohan.id, expectedCloseDate: daysFromNow(-9), closedAt: daysFromNow(-9), notes: "Lost on price to competitor." },
    { title: "GreenChem - Agro Powder Filler", value: 320000, stage: "DISPATCH_INSTALL", probability: 95, contactId: harsh.id, machineId: augerFiller.id, quantity: 1, quoteNumber: "ARC-2026-0069", assignedToId: aarav.id, expectedCloseDate: daysFromNow(5) },
    { title: "Spice Haven - Spice Packing Machine", value: 485000, stage: "NEW_ENQUIRY", probability: 25, contactId: meera.id, machineId: pouchPacker.id, quantity: 1, assignedToId: priya.id, expectedCloseDate: daysFromNow(40) },
  ];

  const deals = await Promise.all(
    dealData.map((d) => db.deal.create({ data: { ...d, notes: d.notes ?? "" } }))
  );
  const d1 = deals[0];
  const d4 = deals[3];
  const d6 = deals[5];

  await Promise.all([
    db.followUp.create({ data: { title: "Call Vikram about 2x Pouch Packer quotation", type: "CALL", dueDate: daysFromNow(0, 11, 30), priority: "HIGH", contactId: vikram.id, dealId: d1.id, assignedToId: priya.id, description: "Share updated delivery timeline + spare parts kit." } }),
    db.followUp.create({ data: { title: "Confirm advance payment & FAT date for MedPlus", type: "EMAIL", dueDate: daysFromNow(0, 15, 0), priority: "HIGH", contactId: arjun.id, dealId: d4.id, assignedToId: rohan.id, description: "Send proforma invoice and FAT checklist." } }),
    db.followUp.create({ data: { title: "WhatsApp follow-up with Lakshmi", type: "WHATSAPP", dueDate: daysFromNow(0, 17, 0), priority: "MEDIUM", contactId: lakshmi.id, assignedToId: rohan.id } }),
    db.followUp.create({ data: { title: "Negotiation call - PureHerbs GMP specs", type: "MEETING", dueDate: daysFromNow(1, 12, 0), priority: "HIGH", contactId: anjali.id, assignedToId: sneha.id, description: "Review SS316 contact parts validation." } }),
    db.followUp.create({ data: { title: "Overdue: layout drawing for Urban Beverages", type: "EMAIL", dueDate: daysFromNow(-2, 10, 0), priority: "HIGH", contactId: karan.id, assignedToId: rohan.id, description: "Send floor plan drawing today." } }),
    db.followUp.create({ data: { title: "Follow up on NutriCare website enquiry", type: "CALL", dueDate: daysFromNow(-1, 16, 0), priority: "MEDIUM", contactId: rahul.id, assignedToId: aarav.id } }),
    db.followUp.create({ data: { title: "Post-installation check-in - CraftTea", type: "CALL", dueDate: daysFromNow(3, 11, 0), priority: "MEDIUM", contactId: ishita.id, assignedToId: priya.id } }),
    db.followUp.create({ data: { title: "Monthly dispatch review meeting", type: "TASK", dueDate: daysFromNow(5, 10, 0), priority: "LOW", assignedToId: aarav.id } }),
    db.followUp.create({ data: { title: "Share FAT video with Skyline Roasters", type: "EMAIL", dueDate: daysFromNow(2, 14, 0), priority: "HIGH", contactId: farhan.id, dealId: d6.id, assignedToId: aarav.id } }),
    db.followUp.create({ data: { title: "Intro WhatsApp message to Bloom Naturals", type: "WHATSAPP", dueDate: daysFromNow(1, 18, 30), priority: "LOW", contactId: nikita.id, assignedToId: priya.id } }),
    db.followUp.create({ data: { title: "Completed: Welcome email to Glam Orbit", type: "EMAIL", dueDate: daysFromNow(-6, 12, 0), priority: "MEDIUM", status: "COMPLETED", contactId: pooja.id, assignedToId: sneha.id, completedAt: daysFromNow(-6, 13, 0) } }),
    db.followUp.create({ data: { title: "Completed: Demo call with Silk Oils", type: "MEETING", dueDate: daysFromNow(-8, 11, 0), priority: "HIGH", status: "COMPLETED", contactId: lakshmi.id, assignedToId: rohan.id, completedAt: daysFromNow(-8, 11, 45) } }),
  ]);

  const act = (type: string, content: string, contactId?: string, dealId?: string, userId?: string, days = -1, hour = 10) =>
    db.activity.create({ data: { type, content, contactId, dealId, userId, createdAt: daysFromNow(days, hour) } });

  await Promise.all([
    act("CREATED", "Lead imported from IndiaMART - Bright Foods Pvt Ltd", vikram.id, undefined, priya.id, -12),
    act("CALL", "Intro call done. Discussed pouch width and film speed.", vikram.id, undefined, priya.id, -8),
    act("STAGE_CHANGE", "Deal moved to QUOTATION - Bright Foods - 2x Pouch Packing Line", vikram.id, d1.id, priya.id, -5),
    act("EMAIL", "Sent quotation PDF ARC-2026-0101 to vikram@brightfoods.in", vikram.id, d1.id, priya.id, -4),
    act("WHATSAPP", "Shared machine video and brochure on WhatsApp", lakshmi.id, undefined, rohan.id, -3),
    act("MEETING", "Demo call with founder. Wants 1L & 500ml bottle changeover.", lakshmi.id, undefined, rohan.id, -6),
    act("NOTE", "PO received; awaiting 40% advance transfer.", arjun.id, d4.id, rohan.id, -2),
    act("CREATED", "Lead captured from website enquiry form - NutriCare", rahul.id, undefined, aarav.id, -7),
    act("STATUS_CHANGE", "Lead converted to CUSTOMER - CraftTea Estates", ishita.id, undefined, priya.id, -20),
    act("NOTE", "Lost to local fabricator on budget.", suresh.id, undefined, rohan.id, -9),
  ]);

  await Promise.all([
    db.emailLog.create({ data: { toEmail: "vikram@brightfoods.in", subject: "Arceus India Quotation ARC-2026-0101", body: "Hi Vikram, please find attached our quotation for 2x Multi-Head Pouch Packing Machines...", status: "SENT", contactId: vikram.id, dealId: d1.id, sentById: priya.id, createdAt: daysFromNow(-4, 12) } }),
    db.emailLog.create({ data: { toEmail: "pooja@glamorbit.com", subject: "Welcome to Arceus India!", body: "Hi Pooja, thanks for your enquiry about our liquid filling line...", status: "SENT", contactId: pooja.id, sentById: sneha.id, createdAt: daysFromNow(-6, 13) } }),
    db.emailLog.create({ data: { toEmail: "karan@urbanbeverages.com", subject: "60 BPM Line Layout & Specs", body: "Hi Karan, sharing the floor layout and power specs...", status: "SENT", contactId: karan.id, sentById: rohan.id, createdAt: daysFromNow(-2, 9) } }),
  ]);

  await Promise.all([
    db.whatsAppLog.create({ data: { toPhone: "+919855577889", message: "Hi Lakshmi! Sharing our edible oil bottling catalog.", status: "READ", contactId: lakshmi.id, sentById: rohan.id, createdAt: daysFromNow(-3, 15) } }),
    db.whatsAppLog.create({ data: { toPhone: "+919811122334", message: "Hi Vikram, quick reminder about our quotation call tomorrow.", status: "DELIVERED", contactId: vikram.id, sentById: priya.id, createdAt: daysFromNow(-1, 18) } }),
    db.whatsAppLog.create({ data: { toPhone: "+919888899001", message: "Thank you for choosing Arceus India, Ishita!", status: "READ", contactId: ishita.id, sentById: priya.id, createdAt: daysFromNow(-20, 11) } }),
  ]);

  console.log("Seeded:", {
    team: team.length,
    machines: machines.length,
    contacts: contacts.length,
    deals: deals.length,
  });
  await db.$disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

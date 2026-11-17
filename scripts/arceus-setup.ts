/**
 * Arceus India setup:
 * 1. Migrate legacy deal stages to the machinery sales pipeline
 * 2. Seed the Arceus India machine catalog
 * 3. Brand the settings (company name, WA template, signature)
 * Run: bun scripts/arceus-setup.ts
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

const STAGE_MAP: Record<string, string> = {
  NEW: "NEW_ENQUIRY",
  QUALIFIED: "REQUIREMENT",
  PROPOSAL: "QUOTATION",
  NEGOTIATION: "NEGOTIATION",
  WON: "WON",
  LOST: "LOST",
};

const MACHINES: { name: string; category: string; description: string; basePrice: number }[] = [
  // FILLING
  { name: "Multi Head Weigh Filler Packing Machine", category: "FILLING", description: "High-speed multi-head weigher for granules, snacks, frozen foods and dry fruits.", basePrice: 5500000 },
  { name: "Four Head Weigh Filler Packing Machine", category: "FILLING", description: "Four-head weigher for accurate pouch packing of granular products.", basePrice: 5800000 },
  { name: "Double Head Weigh Filler Packing Machine", category: "FILLING", description: "Two-head weigh filler for medium-speed granule packing lines.", basePrice: 3400000 },
  { name: "Single Head Weigh Filler Packing Machine", category: "FILLING", description: "Compact single-head weigh filler for startups and low-SKU lines.", basePrice: 2400000 },
  { name: "Auger Filler Powder Packing Machine", category: "FILLING", description: "Servo auger filler for spices, flour, pharmaceutical and chemical powders.", basePrice: 3200000 },
  { name: "Paste Filler Packing Machine", category: "FILLING", description: "Piston paste filler for ketchup, honey, ginger-garlic paste and gels.", basePrice: 3600000 },
  { name: "Liquid Filler Packing Machine", category: "FILLING", description: "Volumetric liquid filler for beverages, oil, milk and thin liquids.", basePrice: 3900000 },
  { name: "Cup Filler Packing Machine", category: "FILLING", description: "Volumetric cup filler for free-flowing granules and pulses.", basePrice: 2800000 },
  // PACKING
  { name: "Flow-wrap Packing Machine", category: "PACKING", description: "Horizontal flow wrapper for biscuits, soap, syringes and bakery items.", basePrice: 4200000 },
  { name: "Conveyor Belt Flow Wrap Packing Machine", category: "PACKING", description: "Flow wrap with feeding conveyor for automated product loading.", basePrice: 4800000 },
  { name: "Chain Pusher Flow Wrap Packing Machine", category: "PACKING", description: "Chain pusher flow wrap for precisely spaced products.", basePrice: 5200000 },
  { name: "Stick Pack / Multi Lane Packing Machine", category: "PACKING", description: "Multi-lane stick pack machine for sachets, powders and liquids.", basePrice: 9500000 },
  { name: "Pick Fill And Seal Packing Machine", category: "PACKING", description: "Rotary pick-fill-seal system for premade pouches.", basePrice: 12000000 },
  { name: "Bulk Bagging And Stitching Packing Machine", category: "PACKING", description: "Bulk bagging with stitching head for 5-50 kg bags.", basePrice: 8500000 },
  { name: "Shrink Tunnel Machine", category: "PACKING", description: "Shrink tunnel for bottle sleeves, trays and tamper-proof packs.", basePrice: 1200000 },
  // HANDLING
  { name: "Z-Bucket Elevator", category: "HANDLING", description: "Gentle Z-type bucket elevator for granules and snacks.", basePrice: 1800000 },
  { name: "Incline Elevator", category: "HANDLING", description: "Incline belt elevator with cleats for product feeding.", basePrice: 1500000 },
  { name: "Screw Elevator", category: "HANDLING", description: "Screw conveyor elevator for powders and granules.", basePrice: 1400000 },
  { name: "Take Off Conveyor", category: "HANDLING", description: "Take-off conveyor for finished pouch collection.", basePrice: 900000 },
  { name: "Finished Product Conveyor", category: "HANDLING", description: "Output conveyor to inspection or packing tables.", basePrice: 900000 },
  { name: "Weigher Platform", category: "HANDLING", description: "Stainless steel platform with support for multihead weighers.", basePrice: 600000 },
  // PROCESS
  { name: "Ribbon Blender", category: "PROCESS", description: "Uniform blending of powders, masala and premixes.", basePrice: 2200000 },
  { name: "Flavoring Drum", category: "PROCESS", description: "Rotary flavoring drum for snacks and namkeen seasoning.", basePrice: 1600000 },
  { name: "Drum Roaster", category: "PROCESS", description: "Roasting drum for nuts, seeds and grains.", basePrice: 2800000 },
];

async function main() {
  // 1. Migrate legacy stages
  for (const [from, to] of Object.entries(STAGE_MAP)) {
    if (from === to) continue;
    const res = await db.deal.updateMany({ where: { stage: from }, data: { stage: to } });
    if (res.count > 0) console.log(`stage ${from} -> ${to}: ${res.count} deals`);
  }

  // 2. Seed machines (only if catalog is empty)
  const machineCount = await db.machine.count();
  if (machineCount === 0) {
    for (const m of MACHINES) {
      await db.machine.create({ data: m });
    }
    console.log(`seeded ${MACHINES.length} machines`);
  } else {
    console.log(`machines already seeded (${machineCount})`);
  }

  // 3. Brand settings
  await db.settings.upsert({
    where: { id: "default" },
    update: {
      companyName: "Arceus India",
      waDefaultTemplate:
        "Namaste {{name}} ji! Arceus India se follow-up kar raha hoon - aapki packing machine enquiry ke liye. Machine ka demo video dekhna chahenge ya quotation chahiye?",
      emailSignature:
        "Arceus India - Packaging & Automation Machines\nPune, Maharashtra | www.arceusind.com\nSales: sales@arceusind.com",
    },
    create: {
      id: "default",
      companyName: "Arceus India",
      waDefaultTemplate:
        "Namaste {{name}} ji! Arceus India se follow-up kar raha hoon - aapki packing machine enquiry ke liye. Machine ka demo video dekhna chahenge ya quotation chahiye?",
      emailSignature:
        "Arceus India - Packaging & Automation Machines\nPune, Maharashtra | www.arceusind.com\nSales: sales@arceusind.com",
    },
  });
  console.log("settings branded for Arceus India");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

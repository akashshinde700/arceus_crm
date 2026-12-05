/**
 * Seed the Arceus India team (login accounts for the CRM).
 *
 * - 1 MANAGER (Rohit Thonge) = the workspace admin
 * - 9 CALLERs (Manoj, Ajay, Pooja, Banesh, Swapnil, Anil, Paritosh, Sandeep, Yash)
 * - 1 inactive CALLER placeholder (Prathmesh Thankur) -- he owns 395 leads in
 *   the TeleCRM export but has no login email yet; activate + set a real email
 *   & password from the Team view when he joins.
 *
 * The script is IDEMPOTENT and non-destructive: it only CREATES members that
 * do not exist yet (matched by email). Existing members -- including their
 * passwords, roles and colors edited in the UI -- are never touched.
 *
 * Default password for every created account: Arceus@123
 * (each member can change it from the topbar user menu).
 *
 * Run:  DATABASE_URL="mysql://..." npx tsx scripts/seed-team.ts
 */
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/password";

const db = new PrismaClient();

const DEFAULT_PASSWORD = "Arceus@123";

const TEAM: {
  name: string;
  email: string;
  role: string;
  color: string;
  active?: boolean;
  password?: false;
}[] = [
  // the manager is the admin of this workspace
  { name: "Rohit Thonge", email: "arceusindia@gmail.com", role: "MANAGER", color: "#6366f1" },
  // callers
  { name: "Manoj Jadhav", email: "mjjadhav043@gmail.com", role: "CALLER", color: "#f97316" },
  { name: "Ajay Patil", email: "ajay.arceusindia@gmail.com", role: "CALLER", color: "#10b981" },
  { name: "Pooja Mahadik", email: "daimyopack@gmail.com", role: "CALLER", color: "#ec4899" },
  { name: "Banesh Jathar", email: "banesharceusindia@gmail.com", role: "CALLER", color: "#8b5cf6" },
  { name: "Swapnil Desai", email: "swapnil9696.arceusindia@gmail.com", role: "CALLER", color: "#f59e0b" },
  { name: "Anil Bomma", email: "anilarceusindia@gmail.com", role: "CALLER", color: "#06b6d4" },
  { name: "Paritosh", email: "paritosharceusindia@gmail.com", role: "CALLER", color: "#84cc16" },
  { name: "Sandeep Meenkere", email: "sandeep.arceusindia@gmail.com", role: "CALLER", color: "#14b8a6" },
  { name: "Yash Vannam", email: "yash.arceusindia@gmail.com", role: "CALLER", color: "#ef4444" },
  // placeholder: owns 395 leads in the TeleCRM export, no real email yet
  { name: "Prathmesh Thankur", email: "prathmesh.thankur@arceus.local", role: "CALLER", color: "#94a3b8", active: false, password: false },
];

async function main() {
  let created = 0;
  let kept = 0;
  const hash = hashPassword(DEFAULT_PASSWORD);

  for (const m of TEAM) {
    const existing = await db.teamMember.findUnique({ where: { email: m.email } });
    if (existing) {
      kept++;
      console.log(`  = ${m.name} (${m.role}) -- already exists, untouched`);
      continue;
    }
    await db.teamMember.create({
      data: {
        name: m.name,
        email: m.email,
        role: m.role,
        color: m.color,
        active: m.active ?? true,
        ...(m.password === false ? {} : { passwordHash: hash }),
      },
    });
    created++;
    console.log(`  + ${m.name} (${m.role}) ${m.active === false ? "[inactive placeholder]" : ""}`);
  }

  console.log(`\nseed-team done: ${created} created, ${kept} already present.`);
  if (created > 0) {
    console.log(`Default password for the new accounts: ${DEFAULT_PASSWORD}`);
    console.log("Ask everyone to change it from the topbar user menu -> Change password.");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());

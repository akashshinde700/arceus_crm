import { PrismaClient } from '@prisma/client'

function createClient() {
  return new PrismaClient({
    // query logging would flood stdout in production - only log problems
    log: ['warn', 'error'],
    // Never let a password hash ride along on `include: { assignedTo: true }`
    // style relations into API responses. The login / password routes opt
    // back in per query with `omit: { passwordHash: false }`.
    omit: { teamMember: { passwordHash: true } },
  })
}

const globalForPrisma = globalThis as unknown as {
  prisma: ReturnType<typeof createClient> | undefined
}

export const db = globalForPrisma.prisma ?? createClient()

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db

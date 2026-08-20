import { PrismaClient } from '@prisma/client';

// A single shared PrismaClient instance, reused across the app (and across
// hot-reloads in dev) rather than opening a new connection pool per request.
const globalForPrisma = globalThis;

export const prisma = globalForPrisma.prisma || new PrismaClient({
  log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

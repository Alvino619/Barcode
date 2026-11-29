import { PrismaClient } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { floristPrisma?: PrismaClient };
export const db = globalForPrisma.floristPrisma ?? new PrismaClient();
if (process.env.NODE_ENV !== 'production') globalForPrisma.floristPrisma = db;

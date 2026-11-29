import { PrismaClient } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export interface Fixture {
  mediaDir: string;
  close(): Promise<void>;
}

/** Each suite owns a temporary PostgreSQL schema, never an existing database/schema. */
export async function createFixture() {
  const source = process.env.DATABASE_URL;
  if (!source) throw new Error('DATABASE_URL must point to an isolated florist test database');
  const url = new URL(source);
  const database = decodeURIComponent(url.pathname.slice(1)).toLowerCase();
  if (!database.includes('florist') || !database.includes('test')) {
    throw new Error('Refusing to run: DATABASE_URL database name must contain both florist and test');
  }
  const schema = `cms_test_${randomBytes(12).toString('hex')}`;
  const admin = new PrismaClient({ datasourceUrl: source });
  const mediaDir = await mkdtemp(join(tmpdir(), 'florist-test-'));
  let created = false;
  try {
    await admin.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    created = true;
    url.searchParams.set('schema', schema);
    const databaseUrl = url.toString();
    execFileSync(process.execPath, [resolve('node_modules/prisma/build/index.js'), 'migrate', 'deploy'], {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: 'pipe',
    });
    process.env.DATABASE_URL = databaseUrl;
    process.env.FLORIST_MEDIA_DIR = mediaDir;
    process.env.APP_ORIGIN = 'http://localhost:3000';
    return {
      mediaDir,
      async close() {
        // Close the application's pool before dropping its schema.
        // This module must load after DATABASE_URL points at the isolated schema.
        const { db } = await import('../server/db');
        await db.$disconnect();
        await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
        await admin.$disconnect();
        await rm(mediaDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    if (created) await admin.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await admin.$disconnect();
    await rm(mediaDir, { recursive: true, force: true });
    throw error;
  }
}

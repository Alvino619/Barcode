import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import { join } from 'node:path';
import { createFixture, type Fixture } from './fixture';
import type * as Live from '../app/api/health/live/route';
import type * as Ready from '../app/api/health/ready/route';

let fixture: Fixture;
let db: PrismaClient;
let live: typeof Live;
let ready: typeof Ready;

beforeAll(async () => {
  // Delay loading the DB singleton until the fixture installs its isolated URL.
  fixture = await createFixture();
  ({ db } = await import('../server/db'));
  live = await import('../app/api/health/live/route');
  ready = await import('../app/api/health/ready/route');
}, 30_000);
afterAll(async () => { if (fixture) await fixture.close(); });

describe('health endpoints', () => {
  it('reports liveness without depending on database or media', async () => {
    const result = live.GET();
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('no-store');
    expect(await result.json()).toEqual({ status: 'ok' });
  });

  it('checks the database and configured media directory without leaking errors', async () => {
    expect((await ready.GET()).status).toBe(200);
    const original = process.env.FLORIST_MEDIA_DIR;
    try {
      process.env.FLORIST_MEDIA_DIR = join(fixture.mediaDir, 'missing');
      const missing = await ready.GET();
      expect(missing.status).toBe(503);
      expect(missing.headers.get('cache-control')).toBe('no-store');
      expect(await missing.json()).toEqual({ status: 'unavailable' });
    } finally {
      process.env.FLORIST_MEDIA_DIR = original;
    }
    const spy = vi.spyOn(db, '$queryRaw').mockRejectedValueOnce(new Error('sensitive database detail'));
    try {
      const failed = await ready.GET();
      expect(failed.status).toBe(503);
      expect(await failed.json()).toEqual({ status: 'unavailable' });
    } finally { spy.mockRestore(); }
  });
});

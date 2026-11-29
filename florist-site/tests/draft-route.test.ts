import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { Fixture } from './fixture';
import type * as Route from '../app/api/drafts/[kind]/route';
import { createFixture } from './fixture';

const context = vi.hoisted(() => ({ token: 'b'.repeat(64) }));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: (name: string) => name === 'florist_session' && context.token ? { value: context.token } : undefined }),
}));

let fixture: Fixture;
let db: PrismaClient;
let route: typeof Route;
let adminId: string;
beforeAll(async () => {
  fixture = await createFixture();
  // The DB singleton must initialize only after the fixture installs its isolated DATABASE_URL.
  ({ db } = await import('../server/db'));
  route = await import('../app/api/drafts/[kind]/route');
  const admin = await db.adminUser.create({ data: { email: 'draft-route@example.test', passwordHash: 'unused' } });
  adminId = admin.id;
  await db.session.create({ data: { adminId, tokenHash: createHash('sha256').update(context.token).digest('hex'), expiresAt: new Date(Date.now() + 60_000) } });
}, 30_000);
afterAll(async () => { if (fixture) await fixture.close(); });

function request(values: Record<string, string>, origin = 'http://localhost:3000') {
  return new Request('http://localhost:3000/api/drafts/category', { method: 'POST', headers: { origin }, body: new URLSearchParams(values) });
}
const params = Promise.resolve({ kind: 'category' });

describe('draft HTTP endpoint', () => {
  it('returns a real 409 for stale versions without changing the draft', async () => {
    const created = await route.POST(request({ name: 'Awal', description: '' }), { params });
    expect(created.status).toBe(200);
    const { id } = await created.json();
    const category = await db.category.findUniqueOrThrow({ where: { id } });
    const input = { id, version: String(category.draftVersion), name: 'Baru', description: '' };
    expect((await route.POST(request(input), { params })).status).toBe(200);
    const stale = await route.POST(request({ ...input, name: 'Usang' }), { params });
    expect(stale.status).toBe(409);
    expect(stale.headers.get('cache-control')).toBe('no-store');
    expect(await stale.json()).toMatchObject({ ok: false, error: expect.stringContaining('muat ulang') });
    const current = await db.category.findUniqueOrThrow({ where: { id }, include: { draftRevision: true } });
    expect(current.draftRevision?.name).toBe('Baru');
    expect(current.draftVersion).toBe(category.draftVersion + 1);
  });

  it('enforces origin, session, validation and the shared mutation limit', async () => {
    expect((await route.POST(request({ name: 'A' }, 'https://evil.example'), { params })).status).toBe(403);
    context.token = '';
    expect((await route.POST(request({ name: 'A' }), { params })).status).toBe(401);
    context.token = 'b'.repeat(64);
    const invalid = await route.POST(request({ name: '', description: '' }), { params });
    expect(invalid.status).toBe(400);
    expect(await invalid.json()).toMatchObject({ fieldErrors: { name: expect.any(Array) } });
    const key = createHash('sha256').update('mutation').update('\0').update(adminId).digest('hex');
    await db.loginLimit.upsert({ where: { key }, create: { key, count: 120, expiresAt: new Date(Date.now() + 60_000) }, update: { count: 120, expiresAt: new Date(Date.now() + 60_000) } });
    expect((await route.POST(request({ name: 'A' }), { params })).status).toBe(429);
  });
});

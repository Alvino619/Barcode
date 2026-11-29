import { createHash } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PrismaClient } from '@prisma/client';
import type { Fixture } from './fixture';
import type * as PublicationRoute from '../app/api/publication/[kind]/[mode]/[id]/route';
import type * as Catalog from '../server/catalog';
import type * as Storefront from '../server/storefront';
import { createFixture } from './fixture';

// Keep authentication, authorization, publication and database transactions real;
// only the Next request context and the on-demand cache API are substituted.
const context = vi.hoisted(() => ({
  headers: new Headers({ origin: 'http://localhost:3000' }),
  token: 'a'.repeat(64),
  revalidatePath: vi.fn(),
}));
vi.mock('next/headers', () => ({
  headers: async () => context.headers,
  cookies: async () => ({ get: (name: string) => name === 'florist_session' ? { value: context.token } : undefined }),
}));
vi.mock('next/cache', () => ({ revalidatePath: context.revalidatePath }));

let fixture: Fixture;
let db: PrismaClient;
let publication: typeof PublicationRoute;
let catalog: typeof Catalog;
let storefront: typeof Storefront;

beforeAll(async () => {
  fixture = await createFixture();
  // These modules initialize the DB singleton, so load them only after the fixture sets DATABASE_URL.
  ({ db } = await import('../server/db'));
  catalog = await import('../server/catalog');
  storefront = await import('../server/storefront');
  publication = await import('../app/api/publication/[kind]/[mode]/[id]/route');
  const admin = await db.adminUser.create({ data: { email: 'revalidation@example.test', passwordHash: 'unused' } });
  await db.session.create({ data: {
    adminId: admin.id,
    tokenHash: createHash('sha256').update(context.token).digest('hex'),
    expiresAt: new Date(Date.now() + 60_000),
  } });
}, 30_000);
afterAll(async () => { if (fixture) await fixture.close(); });
beforeEach(() => { context.revalidatePath.mockReset(); });

function request(kind: string, mode: string, id: string, origin = 'http://localhost:3000') {
  return publication.POST(
    new Request(`http://localhost:3000/api/publication/${kind}/${mode}/${id}`, { method: 'POST', headers: { origin } }),
    { params: Promise.resolve({ kind, mode, id }) },
  );
}

describe('publication and on-demand revalidation', () => {
  it('retains a committed publication and warns when revalidatePath throws', async () => {
    const id = await catalog.saveDraft('category', { name: 'Bunga untuk cache', description: '' });
    expect((await storefront.loadPublicStorefront()).categories.some(category => category.id === id)).toBe(false);
    context.revalidatePath.mockImplementation(() => { throw new Error('cache unavailable'); });

    const response = await request('category', 'publish', id);
    const result = await response.json();

    expect(context.revalidatePath).toHaveBeenCalledExactlyOnceWith('/');
    expect(response.status).toBe(200);
    expect(result).toMatchObject({ ok: true, id, warning: expect.any(String) });
    expect(result.warning).not.toContain('cache unavailable');
    const category = await db.category.findUniqueOrThrow({ where: { id }, include: { publishedRevision: true } });
    expect(category.publishedRevision).toMatchObject({ name: 'Bunga untuk cache' });
    expect(category.publishedDraftVersion).toBe(category.draftVersion);
    // This is a fresh database query, not proof that an already cached HTTP page changed.
    expect((await storefront.loadPublicStorefront()).categories).toContainEqual({ id, name: 'Bunga untuk cache', description: '' });
  });

  it('does not invalidate the cache when publication fails', async () => {
    const response = await request('category', 'publish', 'missing-category');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ ok: false });
    expect(context.revalidatePath).not.toHaveBeenCalled();
  });

  it('returns HTTP 409 for publication and dependency conflicts without revalidation', async () => {
    const category = await catalog.saveDraft('category', { name: 'Konflik', description: '' });
    const product = await catalog.saveDraft('product', { name: 'Mawar', description: '', priceIdr: 1, available: true, featured: false, categoryId: category, assetIds: [] });
    const unpublishedCategory = await request('product', 'publish', product);
    expect(unpublishedCategory.status).toBe(409);
    expect(await unpublishedCategory.json()).toMatchObject({ ok: false, error: expect.any(String) });
    expect(context.revalidatePath).not.toHaveBeenCalled();

    expect((await request('category', 'publish', category)).status).toBe(200);
    expect((await request('product', 'publish', product)).status).toBe(200);
    expect(context.revalidatePath).toHaveBeenCalledTimes(2);
    context.revalidatePath.mockClear();
    for (const mode of ['unpublish', 'delete']) {
      const response = await request('category', mode, category);
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({ ok: false, error: expect.any(String) });
    }
    expect(context.revalidatePath).not.toHaveBeenCalled();
    expect((await request('product', 'unpublish', product)).status).toBe(200);
    expect((await request('product', 'delete', product)).status).toBe(200);
    expect(context.revalidatePath).toHaveBeenCalledTimes(2);
  });

  it('enforces origin, authentication, and the mutation rate limit', async () => {
    const id = await catalog.saveDraft('category', { name: 'Keamanan', description: '' });
    expect((await request('category', 'publish', id, 'https://invalid.example')).status).toBe(403);
    expect((await request('category', 'publish', id, '')).status).toBe(403);
    const token = context.token;
    context.token = '';
    try { expect((await request('category', 'publish', id)).status).toBe(401); }
    finally { context.token = token; }
    const admin = await db.adminUser.findUniqueOrThrow({ where: { email: 'revalidation@example.test' } });
    const key = createHash('sha256').update('mutation').update('\0').update(admin.id).digest('hex');
    await db.loginLimit.upsert({ where: { key }, create: { key, count: 120, expiresAt: new Date(Date.now() + 60_000) }, update: { count: 120, expiresAt: new Date(Date.now() + 60_000) } });
    try { expect((await request('category', 'publish', id)).status).toBe(429); }
    finally { await db.loginLimit.deleteMany({ where: { key } }); }
    expect(context.revalidatePath).not.toHaveBeenCalled();
  });

});

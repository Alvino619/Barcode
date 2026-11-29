import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { hash } from 'bcryptjs';
import type { Fixture } from './fixture';
import type * as Auth from '../server/auth';
import type * as Security from '../server/security';
import type { PrismaClient } from '@prisma/client';
import { createFixture } from './fixture';

// Replace only Next's request context; authentication, hashing and database remain real.
const context = vi.hoisted(() => ({
  headers: new Headers(),
  cookies: new Map<string, { value: string; options?: Record<string, unknown> }>(),
}));
vi.mock('next/headers', () => ({
  headers: async () => context.headers,
  cookies: async () => ({
    get: (name: string) => context.cookies.get(name),
    set: (name: string, value: string, options: Record<string, unknown>) => context.cookies.set(name, { value, options }),
  }),
}));

let fixture: Fixture;
let auth: typeof Auth;
let security: typeof Security;
let db: PrismaClient;
beforeAll(async () => {
  fixture = await createFixture();
  process.env.TRUST_PROXY = '1';
  // Request modules must load after the fixture installs its isolated DATABASE_URL.
  auth = await import('../server/auth');
  security = await import('../server/security');
  ({ db } = await import('../server/db'));
}, 30_000);
afterAll(async () => { if (fixture) await fixture.close(); });
beforeEach(() => {
  context.cookies.clear();
  context.headers = new Headers({ origin: 'http://localhost:3000', 'x-real-ip': '192.0.2.1' });
});

describe('authentication against PostgreSQL', () => {
  it('creates a hashed session, validates active accounts and removes it on logout', async () => {
    const admin = await db.adminUser.create({ data: { email: 'owner@example.test', passwordHash: await hash('strong-password-123', 4) } });
    expect(await auth.login(' OWNER@example.test ', 'wrong-password')).toBe(false);
    expect(await auth.login(' OWNER@example.test ', 'strong-password-123')).toBe(true);
    const cookie = context.cookies.get('florist_session');
    expect(cookie?.value).toMatch(/^[a-f0-9]{64}$/);
    expect(cookie?.options).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/', secure: false });
    const session = await db.session.findFirstOrThrow({ where: { adminId: admin.id } });
    expect(session.tokenHash).toBe(createHash('sha256').update(cookie!.value).digest('hex'));
    expect(session.tokenHash).not.toBe(cookie!.value);
    expect(await auth.getAdmin()).toEqual({ id: admin.id, email: admin.email });
    await auth.logout();
    expect(await db.session.count({ where: { adminId: admin.id } })).toBe(0);
    expect(await auth.getAdmin()).toBeNull();
    expect(await auth.login(admin.email, 'strong-password-123')).toBe(true);
    await db.adminUser.update({ where: { id: admin.id }, data: { active: false } });
    expect(await auth.getAdmin()).toBeNull();
    expect(await db.session.count({ where: { adminId: admin.id } })).toBe(0);
    expect(await auth.login(admin.email, 'strong-password-123')).toBe(false);
  });

  it('rejects anonymous requests and missing or foreign origins', async () => {
    await expect(auth.requireAdmin()).rejects.toMatchObject({ status: 401 });
    await expect(security.assertSameOrigin(new Request('http://localhost:3000/', { headers: { origin: 'https://attacker.test' } }))).rejects.toMatchObject({ status: 403 });
    await expect(security.assertSameOrigin(new Request('http://localhost:3000/'))).rejects.toMatchObject({ status: 403 });
    context.headers.set('origin', 'https://attacker.test');
    await expect(auth.login('owner@example.test', 'anything')).rejects.toMatchObject({ status: 403 });
  });

  it('enforces email and IP limits despite forged forwarded headers', async () => {
    for (let i = 0; i < 5; i++) {
      context.headers.set('x-forwarded-for', `198.51.100.${i + 1}`);
      expect(await auth.login('limited@example.test', 'wrong')).toBe(false);
    }
    await expect(auth.login('limited@example.test', 'wrong')).rejects.toMatchObject({ status: 429 });
    const req = new Request('http://localhost:3000/', { headers: { 'x-real-ip': '192.0.2.9', 'x-forwarded-for': '203.0.113.8' } });
    expect(await security.clientIp(req)).toBe('192.0.2.9');
    const onlyForwarded = new Request('http://localhost:3000/', { headers: { 'x-forwarded-for': '203.0.113.8' } });
    await expect(security.clientIp(onlyForwarded)).rejects.toMatchObject({ status: 403 });
    for (let i = 0; i < 30; i++) await security.reserveLoginAttempt(`distinct-${i}@example.test`, '192.0.2.99');
    await expect(security.reserveLoginAttempt('another@example.test', '192.0.2.99')).rejects.toMatchObject({ status: 429 });
    const rowsBefore = await db.loginLimit.count();
    for (let i = 0; i < 10; i++) {
      await expect(security.reserveLoginAttempt(`blocked-${i}@example.test`, '192.0.2.99')).rejects.toMatchObject({ status: 429 });
    }
    expect(await db.loginLimit.count()).toBe(rowsBefore);
  });

  it('expires sessions and applies upload and mutation limits per admin', async () => {
    const admin = await db.adminUser.create({ data: { email: 'expired@example.test', passwordHash: await hash('strong-password-123', 4) } });
    const token = 'a'.repeat(64);
    context.cookies.set('florist_session', { value: token });
    await db.session.create({ data: { adminId: admin.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(0) } });
    expect(await auth.getAdmin()).toBeNull();
    for (let i = 0; i < 30; i++) await security.enforceUploadLimit(admin.id);
    await expect(security.enforceUploadLimit(admin.id)).rejects.toMatchObject({ status: 429 });
    for (let i = 0; i < 120; i++) await security.enforceMutationLimit(admin.id);
    await expect(security.enforceMutationLimit(admin.id)).rejects.toMatchObject({ status: 429 });
  }, 20_000);
});

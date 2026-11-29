import { createHash, randomBytes } from "node:crypto";
import { compare } from "bcryptjs";
import { cookies } from "next/headers";
import { z } from "zod";
import { db } from "./db";
import {
  appOrigin, assertSameOrigin, clientIp, enforceMutationLimit,
  releaseLoginAttempt, reserveLoginAttempt, SecurityError,
} from "./security";

const SESSION_COOKIE = "florist_session";
const SESSION_DURATION_MS = 8 * 60 * 60 * 1000;
// Match the work factor used by bootstrap-admin for unknown accounts.
const dummyHash = "$2b$12$2eicuMfc1u1iTD3nbMdGM./3j.O3JGd8X0tOgLz6r1fhuE94MWQ12";
const emailSchema = z.string().trim().toLowerCase().email().max(254);

function tokenHash(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export async function getAdmin(): Promise<{ id: string; email: string } | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const session = await db.session.findUnique({
    where: { tokenHash: tokenHash(token) },
    include: { admin: { select: { id: true, email: true, active: true } } },
  });
  if (!session) return null;
  if (session.expiresAt <= new Date() || !session.admin.active) {
    await db.session.deleteMany({
      where: session.admin.active ? { id: session.id } : { adminId: session.admin.id },
    });
    return null;
  }
  return { id: session.admin.id, email: session.admin.email };
}

export async function requireAdmin(): Promise<{ id: string; email: string }> {
  const admin = await getAdmin();
  if (!admin) throw new SecurityError(401, "Silakan masuk terlebih dahulu.");
  return admin;
}

export async function login(email: string, password: string): Promise<boolean> {
  await assertSameOrigin();
  const ip = await clientIp();
  // Even malformed credentials consume an IP and email attempt.
  const rawEmail = typeof email === "string" ? email.trim().toLowerCase().slice(0, 254) : "";
  const reservations = await reserveLoginAttempt(rawEmail, ip);
  const parsedEmail = emailSchema.safeParse(email);
  const validPassword = typeof password === "string" && Buffer.byteLength(password, "utf8") <= 72;
  const admin = parsedEmail.success && validPassword
    ? await db.adminUser.findUnique({ where: { email: parsedEmail.data } })
    : null;
  const matches = await compare(validPassword ? password : "", admin?.passwordHash ?? dummyHash);
  if (!admin || !admin.active || !matches) return false;

  await releaseLoginAttempt(reservations);
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DURATION_MS);
  await db.session.create({ data: { tokenHash: tokenHash(token), adminId: admin.id, expiresAt } });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, secure: appOrigin().startsWith("https:"), sameSite: "lax", path: "/", expires: expiresAt,
  });
  return true;
}

export async function logout(): Promise<void> {
  await assertSameOrigin();
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) {
    const admin = await getAdmin();
    if (admin) await enforceMutationLimit(admin.id);
    await db.session.deleteMany({ where: { tokenHash: tokenHash(token) } });
  }
  jar.set(SESSION_COOKIE, "", {
    httpOnly: true, secure: appOrigin().startsWith("https:"), sameSite: "lax", path: "/", expires: new Date(0),
  });
}

import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { headers } from "next/headers";
import { db } from "./db";

export class SecurityError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = "SecurityError";
  }
}

// APP_ORIGIN must be the externally visible origin, not an untrusted Host header.
export function appOrigin(): string {
  const configured = process.env.APP_ORIGIN;
  if (!configured) throw new Error("APP_ORIGIN belum dikonfigurasi.");
  const url = new URL(configured);
  if ((url.protocol !== "https:" && url.protocol !== "http:") || url.origin !== configured) {
    throw new Error("APP_ORIGIN harus berupa origin HTTP(S) tanpa path.");
  }
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new Error("APP_ORIGIN produksi harus menggunakan HTTPS.");
  }
  return url.origin;
}

export async function assertSameOrigin(request?: Request): Promise<void> {
  const origin = request ? request.headers.get("origin") : (await headers()).get("origin");
  if (!origin || origin !== appOrigin()) {
    throw new SecurityError(403, "Origin permintaan tidak diizinkan.");
  }
}

// The reverse proxy must strip client-supplied X-Real-IP and replace it with the
// actual remote address. Never use X-Forwarded-For as a fallback.
export async function clientIp(request?: Request): Promise<string> {
  if (process.env.TRUST_PROXY !== "1") {
    throw new Error("TRUST_PROXY harus diaktifkan hanya setelah proxy menyaring X-Real-IP.");
  }
  const value = request ? request.headers.get("x-real-ip") : (await headers()).get("x-real-ip");
  if (!value || !isIP(value)) throw new SecurityError(403, "Alamat klien tidak tersedia.");
  if (isIP(value) === 4) return value;
  const canonical = new URL(`http://[${value}]/`).hostname.slice(1, -1);
  // Treat IPv4-mapped IPv6 as the same address as its IPv4 representation.
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(canonical);
  if (mapped) {
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    return `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  }
  return canonical;
}

function limitKey(scope: string, value: string): string {
  return createHash("sha256").update(scope).update("\0").update(value).digest("hex");
}

type Limit = { key: string; maximum: number };
type Reservation = { key: string; expiresAt: Date };

// Reserve attempts before doing work, so concurrent requests cannot all pass the
// limit. Expired windows are reset atomically by PostgreSQL, across processes.
async function reserveLimits(limits: Limit[]): Promise<Reservation[]> {
  const result = await db.$transaction(async (tx) => {
    const reservations: Reservation[] = [];
    let exceeded = false;
    for (const limit of limits) {
      const rows = await tx.$queryRaw<Array<{ count: number; expiresAt: Date }>>`
        INSERT INTO "LoginLimit" ("key", "count", "expiresAt")
        VALUES (${limit.key}, 1, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '15 minutes')
        ON CONFLICT ("key") DO UPDATE SET
          "count" = CASE WHEN "LoginLimit"."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') THEN 1 ELSE "LoginLimit"."count" + 1 END,
          "expiresAt" = CASE WHEN "LoginLimit"."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') THEN (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '15 minutes' ELSE "LoginLimit"."expiresAt" END
        RETURNING "count", "expiresAt"
      `;
      const row = rows[0];
      if (!row) throw new Error("Gagal mencatat batas permintaan.");
      reservations.push({ key: limit.key, expiresAt: row.expiresAt });
      if (row.count > limit.maximum) {
        exceeded = true;
        break;
      }
    }
    return { reservations, exceeded };
  });
  if (result.exceeded) throw new SecurityError(429, "Terlalu banyak percobaan. Coba lagi nanti.");
  return result.reservations;
}

export async function reserveLoginAttempt(email: string, ip: string): Promise<Reservation[]> {
  return reserveLimits([
    { key: limitKey("login-ip", ip), maximum: 30 },
    { key: limitKey("login-email", email), maximum: 5 },
  ]);
}

// A successful login is not a failed attempt. Match the original window so a
// slow login cannot reduce a newly reset window's count.
export async function releaseLoginAttempt(reservations: Reservation[]): Promise<void> {
  await db.$transaction(async (tx) => {
    for (const reservation of reservations) {
      await tx.loginLimit.updateMany({
        where: { key: reservation.key, expiresAt: reservation.expiresAt, count: { gt: 0 } },
        data: { count: { decrement: 1 } },
      });
    }
  });
}

export async function enforceMutationLimit(adminId: string): Promise<void> {
  await reserveLimits([{ key: limitKey("mutation", adminId), maximum: 120 }]);
}

export async function enforceUploadLimit(adminId: string): Promise<void> {
  await reserveLimits([{ key: limitKey("upload", adminId), maximum: 30 }]);
}

import { hash } from "bcryptjs";
import { z } from "zod";
import { db } from "../server/db";

async function main(): Promise<void> {
  const email = z.string().trim().toLowerCase().email().max(254).parse(process.env.ADMIN_EMAIL);
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < 12 || Buffer.byteLength(password, "utf8") > 72) {
    throw new Error("ADMIN_PASSWORD harus minimal 12 karakter dan maksimal 72 byte UTF-8.");
  }
  if (await db.adminUser.findUnique({ where: { email }, select: { id: true } })) {
    throw new Error("Admin dengan email tersebut sudah ada.");
  }
  const passwordHash = await hash(password, 12);
  await db.adminUser.create({ data: { email, passwordHash, active: true } });
  console.log("Admin berhasil dibuat.");
}

main().catch(() => {
  // Avoid leaking credentials, connection strings, or database error details.
  console.error("Gagal membuat admin. Periksa ADMIN_EMAIL, ADMIN_PASSWORD, dan koneksi database; email tidak boleh duplikat.");
  process.exitCode = 1;
}).finally(async () => {
  await db.$disconnect();
});

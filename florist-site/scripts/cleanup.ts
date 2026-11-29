import { cleanupMedia } from '../server/media';
import { db } from '../server/db';

async function main() {
  try {
    await cleanupMedia();
  } finally {
    await db.$disconnect();
  }
}

main().catch(() => {
  console.error('Pembersihan media gagal; periksa konfigurasi, database, dan volume media.');
  process.exitCode = 1;
});

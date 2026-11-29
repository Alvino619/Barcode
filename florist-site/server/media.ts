import { randomBytes } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type Sharp, type OutputInfo } from 'sharp';
import type { Prisma } from '@prisma/client';
import { db } from './db';

export const MAX_IMAGE_SIZE = 8 * 1024 * 1024;
const MAX_PIXELS = 20_000_000;
const GRACE_MS = 24 * 60 * 60 * 1000;
const KEY_PATTERN = /^[a-f0-9]{64}$/;

export class MediaError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function directory(): string {
  const dir = process.env.FLORIST_MEDIA_DIR;
  if (!dir || !path.isAbsolute(dir)) throw new Error('FLORIST_MEDIA_DIR must be an absolute path');
  return dir;
}

function assetPath(key: string): string {
  if (!KEY_PATTERN.test(key)) throw new MediaError(404, 'Gambar tidak ditemukan.');
  return path.join(directory(), `${key}.webp`);
}

function imageSignature(bytes: Buffer): boolean {
  return (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    || (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    || (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP');
}

// Some decoders accept an APNG as a still PNG, so inspect its chunks too.
function isAnimatedPng(bytes: Buffer): boolean {
  if (bytes.length < 8 || !bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    if (offset + 12 + length > bytes.length) break;
    if (bytes.toString('ascii', offset + 4, offset + 8) === 'acTL') return true;
    offset += 12 + length;
  }
  return false;
}

export async function saveUpload(bytes: Buffer) {
  if (bytes.length > MAX_IMAGE_SIZE) throw new MediaError(413, 'Ukuran gambar maksimal 8 MiB.');
  if (!imageSignature(bytes) || isAnimatedPng(bytes)) throw new MediaError(415, 'Gunakan gambar JPEG, PNG, atau WebP yang valid dan tidak beranimasi.');
  let image: Sharp;
  try {
    image = sharp(bytes, { limitInputPixels: MAX_PIXELS, animated: true, failOn: 'warning' });
    const metadata = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(metadata.format ?? '') || !metadata.width || !metadata.height || metadata.width * metadata.height > MAX_PIXELS || (metadata.pages ?? 1) !== 1) {
      throw new Error('Unsupported image');
    }
  } catch {
    throw new MediaError(415, 'Gambar rusak, beranimasi, atau melebihi 20 megapiksel.');
  }

  const dir = directory();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const key = randomBytes(32).toString('hex');
  const finalPath = assetPath(key);
  const tempPath = path.join(dir, `.${key}.tmp`);
  const file = await open(tempPath, 'wx', 0o600);
  await file.close();
  let moved = false;
  try {
    let info: OutputInfo;
    try {
      info = await image.rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toFile(tempPath);
    } catch {
      throw new MediaError(415, 'Gambar rusak atau tidak dapat diproses.');
    }
    await rename(tempPath, finalPath);
    moved = true;
    const asset = await db.asset.create({ data: { key, mime: 'image/webp', width: info.width, height: info.height, byteSize: info.size, orphanedAt: new Date() } });
    return { id: asset.id, key: asset.key, url: `/media/${asset.key}`, width: asset.width, height: asset.height, byteSize: asset.byteSize };
  } catch (error) {
    await unlink(moved ? finalPath : tempPath).catch(() => {});
    throw error;
  }
}

export async function readMedia(key: string, admin: boolean) {
  if (!KEY_PATTERN.test(key)) return null;
  const asset = await db.asset.findUnique({
    where: { key },
    select: {
      deletingAt: true,
      productImages: { where: { productRevision: { publishedFor: { isNot: null }, category: { publishedRevisionId: { not: null } } } }, select: { id: true }, take: 1 },
      landingRevisions: { where: { publishedFor: { isNot: null } }, select: { id: true }, take: 1 },
    },
  });
  if (!asset || asset.deletingAt) return null;
  const published = asset.productImages.length > 0 || asset.landingRevisions.length > 0;
  if (!published && !admin) return null;
  try {
    return { bytes: await readFile(assetPath(key)), published };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

// Attachment and publication transactions must acquire this same transaction lock.
async function lockMedia(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(734892104)::text`;
}

async function unlinkMarked(id: string, key: string) {
  try {
    await unlink(assetPath(key));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  await db.asset.deleteMany({ where: { id, deletingAt: { not: null } } });
}

export async function deleteAsset(id: string): Promise<boolean> {
  const asset = await db.$transaction(async (tx) => {
    await lockMedia(tx);
    const current = await tx.asset.findUnique({ where: { id } });
    if (!current) return null;
    const [productUse, landingUse] = await Promise.all([
      tx.productRevisionImage.count({ where: { assetId: id, productRevision: { OR: [{ draftFor: { isNot: null } }, { publishedFor: { isNot: null } }] } } }),
      tx.landingItemRevision.count({ where: { assetId: id, OR: [{ draftFor: { isNot: null } }, { publishedFor: { isNot: null } }] } }),
    ]);
    if (productUse || landingUse) throw new MediaError(409, 'Gambar masih digunakan oleh draft atau konten terbit. Lepaskan gambar terlebih dahulu.');
    // Superseded revisions cannot be restored or reattached; remove them before
    // removing their asset so restrictive foreign keys remain effective.
    await tx.productRevision.deleteMany({ where: { draftFor: null, publishedFor: null, images: { some: { assetId: id } } } });
    await tx.landingItemRevision.deleteMany({ where: { assetId: id, draftFor: null, publishedFor: null } });
    return tx.asset.update({ where: { id }, data: { deletingAt: current.deletingAt ?? new Date() } });
  });
  if (!asset) return false;
  await unlinkMarked(asset.id, asset.key);
  return true;
}

export async function cleanupMedia(): Promise<void> {
  const cutoff = new Date(Date.now() - GRACE_MS);
  await db.$transaction(async (tx) => {
    await lockMedia(tx);
    const obsolete = { retiredAt: { lt: cutoff }, draftFor: null, publishedFor: null };
    await tx.productRevision.deleteMany({ where: obsolete });
    await tx.landingItemRevision.deleteMany({ where: obsolete });
    await tx.categoryRevision.deleteMany({ where: obsolete });
    await tx.storeRevision.deleteMany({ where: obsolete });
    const unreferenced = { productImages: { none: {} }, landingRevisions: { none: {} } };
    await tx.asset.updateMany({
      where: { deletingAt: null, orphanedAt: null, ...unreferenced },
      data: { orphanedAt: new Date() },
    });
    await tx.asset.updateMany({
      where: { deletingAt: null, orphanedAt: { lt: cutoff }, ...unreferenced },
      data: { deletingAt: new Date() },
    });
    await tx.loginLimit.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  });
  // Marking is committed before unlink. Failures retain the marker for retry.
  const pending = await db.asset.findMany({ where: { deletingAt: { not: null } }, select: { id: true, key: true } });
  const failures: unknown[] = [];
  for (const asset of pending) {
    try { await unlinkMarked(asset.id, asset.key); } catch (error) { failures.push(error); }
  }
  if (failures.length) throw new Error(`Gagal menghapus ${failures.length} file media; akan dicoba lagi.`);
}

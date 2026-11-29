import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import type { PrismaClient } from '@prisma/client';
import type { Fixture } from './fixture';
import type * as Catalog from '../server/catalog';
import type * as Media from '../server/media';
import type * as Storefront from '../server/storefront';
import { categorySchema, landingSchema, productSchema, storeSchema } from '../server/validation';
import { createFixture } from './fixture';

let fixture: Fixture;
let db: PrismaClient;
let catalog: typeof Catalog;
let media: typeof Media;
let storefront: typeof Storefront;

beforeAll(async () => {
  fixture = await createFixture();
  // Modules load only after the isolated schema is installed in DATABASE_URL.
  ({ db } = await import('../server/db'));
  catalog = await import('../server/catalog');
  media = await import('../server/media');
  storefront = await import('../server/storefront');
}, 30_000);
afterAll(async () => { if (fixture) await fixture.close(); });

async function image() {
  const input = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#c07080' } }).png().toBuffer();
  return media.saveUpload(input);
}

describe('draft and published storefront', () => {
  it('validates prices, text, contact URLs and image descriptions', () => {
    expect(categorySchema.safeParse({ name: '', description: '' }).success).toBe(false);
    expect(productSchema.safeParse({ name: 'Buket', description: '', priceIdr: -1, available: true, featured: false, categoryId: 'category', assetIds: [] }).success).toBe(false);
    expect(productSchema.safeParse({ name: 'Buket', description: '', priceIdr: 1.5, available: true, featured: false, categoryId: 'category', assetIds: [] }).success).toBe(false);
    expect(storeSchema.safeParse({ name: 'Toko', description: '', address: '', openingHours: '', whatsapp: '0812 345', instagramUrl: 'http://example.com', facebookUrl: '', tiktokUrl: '' }).success).toBe(false);
    expect(landingSchema.safeParse({ kind: 'BANNER', assetId: 'asset', alt: '', position: 0, caption: '' }).success).toBe(false);
  });

  it('rolls back failed drafts without creating partially initialized entities', async () => {
    const before = await db.product.count();
    await expect(catalog.saveDraft('product', { name: 'Bunga', description: '', priceIdr: 1, available: true, featured: false, categoryId: 'missing', assetIds: [] })).rejects.toMatchObject({ status: 409 });
    expect(await db.product.count()).toBe(before);
  });

  it('isolates drafts, enforces dependencies and conflicts, and publishes immutable revisions', async () => {
    const oldImage = await image();
    const newImage = await image();
    const category = await catalog.saveDraft('category', { name: 'Buket', description: '' });
    const productInput = { name: 'Mawar', description: 'Segar', priceIdr: 150000, available: true, featured: true, categoryId: category, assetIds: [oldImage.id] };
    const product = await catalog.saveDraft('product', productInput);
    expect((await storefront.loadPublicStorefront()).products).toEqual([]);
    expect((await storefront.loadPreviewStorefront()).products).toMatchObject([{ id: product, name: 'Mawar', priceIdr: 150000, images: [{ key: oldImage.key }] }]);
    expect(await media.readMedia(oldImage.key, false)).toBeNull();
    expect(await media.readMedia(oldImage.key, true)).not.toBeNull();
    await expect(catalog.publish('product', product)).rejects.toMatchObject({ status: 409 });
    await catalog.publish('category', category);
    await catalog.publish('product', product);
    const published = await db.product.findUniqueOrThrow({ where: { id: product } });
    expect(published.publishedDraftVersion).toBe(published.draftVersion);
    expect((await storefront.loadPublicStorefront()).products).toMatchObject([{ id: product, name: 'Mawar', priceIdr: 150000, available: true, images: [{ key: oldImage.key }] }]);
    expect((await media.readMedia(oldImage.key, false))?.published).toBe(true);
    await expect(catalog.unpublish('category', category)).rejects.toMatchObject({ status: 409 });
    await expect(catalog.deleteEntity('category', category)).rejects.toMatchObject({ status: 409 });

    await catalog.saveDraft('product', { ...productInput, id: product, version: published.draftVersion, name: 'Mawar Baru', available: false, assetIds: [newImage.id] });
    await expect(catalog.saveDraft('product', { ...productInput, id: product, version: published.draftVersion, name: 'Stale' })).rejects.toMatchObject({ status: 409 });
    const edited = await db.product.findUniqueOrThrow({ where: { id: product } });
    expect(edited.publishedRevisionId).toBe(published.publishedRevisionId);
    expect(edited.publishedDraftVersion).not.toBe(edited.draftVersion);
    expect((await storefront.loadPublicStorefront()).products).toMatchObject([{ name: 'Mawar', images: [{ key: oldImage.key }] }]);
    expect((await storefront.loadPreviewStorefront()).products).toMatchObject([{ name: 'Mawar Baru', available: false, images: [{ key: newImage.key }] }]);
    await expect(media.deleteAsset(oldImage.id)).rejects.toMatchObject({ status: 409 });
    await expect(media.deleteAsset(newImage.id)).rejects.toMatchObject({ status: 409 });
    await catalog.publish('product', product);
    expect((await storefront.loadPublicStorefront()).products).toMatchObject([{ name: 'Mawar Baru', available: false, images: [{ key: newImage.key }] }]);
    expect(await media.readMedia(oldImage.key, false)).toBeNull();
    await catalog.unpublish('product', product);
    expect((await storefront.loadPublicStorefront()).products).toEqual([]);
    await expect(catalog.deleteEntity('category', category)).rejects.toMatchObject({ status: 409 });
    await catalog.unpublish('category', category);
    await catalog.deleteEntity('product', product);
    await catalog.deleteEntity('category', category);
  });

  it('publishes store, banners and gallery without leaking saved draft changes', async () => {
    const banner = await image();
    const gallery = await image();
    const store = { name: 'Toko Bunga', description: '', address: 'Jalan Mawar', openingHours: '09.00–17.00', whatsapp: '628123456789', instagramUrl: 'https://instagram.com/example', facebookUrl: null, tiktokUrl: null };
    await catalog.saveDraft('store', store);
    const bannerId = await catalog.saveDraft('landing', { kind: 'BANNER', assetId: banner.id, alt: 'Bunga merah', caption: null, position: 0 });
    const galleryId = await catalog.saveDraft('landing', { kind: 'GALLERY', assetId: gallery.id, alt: 'Bunga putih', caption: 'Koleksi', position: 0 });
    const before = await storefront.loadPublicStorefront();
    expect(before.store).toBeNull();
    expect(before.banners).toEqual([]);
    expect(before.gallery).toEqual([]);
    await catalog.publish('store', 'store');
    await catalog.publish('landing', bannerId);
    await catalog.publish('landing', galleryId);
    const visible = await storefront.loadPublicStorefront();
    expect(visible.store).toMatchObject({ name: store.name, whatsapp: store.whatsapp });
    expect(visible.banners).toMatchObject([{ alt: 'Bunga merah', image: { key: banner.key } }]);
    expect(visible.gallery).toMatchObject([{ alt: 'Bunga putih', image: { key: gallery.key } }]);
    await catalog.saveDraft('store', { ...store, version: 1, name: 'Nama baru' });
    expect((await storefront.loadPublicStorefront()).store?.name).toBe('Toko Bunga');
    expect((await storefront.loadPreviewStorefront()).store?.name).toBe('Nama baru');
    await catalog.deleteEntity('landing', bannerId);
    expect((await storefront.loadPublicStorefront()).banners).toEqual([]);
  });

  it('rejects invalid images, preserves referenced files during cleanup and collects old orphans', async () => {
    await expect(media.saveUpload(Buffer.from('<svg/>'))).rejects.toMatchObject({ status: 415 });
    await expect(media.saveUpload(Buffer.alloc(media.MAX_IMAGE_SIZE + 1))).rejects.toMatchObject({ status: 413 });
    const large = await sharp({ create: { width: 4500, height: 4500, channels: 3, background: '#fff' } }).png().toBuffer();
    await expect(media.saveUpload(large)).rejects.toMatchObject({ status: 415 });
    expect(await media.readMedia('../secret', true)).toBeNull();
    const keep = await image();
    const orphan = await image();
    const item = await catalog.saveDraft('landing', { kind: 'GALLERY', assetId: keep.id, alt: 'Disimpan', caption: null, position: 1 });
    const old = new Date(Date.now() - 25 * 60 * 60 * 1000);
    await db.asset.updateMany({ where: { id: { in: [keep.id, orphan.id] } }, data: { orphanedAt: old } });
    await media.cleanupMedia();
    expect(await media.readMedia(keep.key, true)).not.toBeNull();
    expect(await db.asset.findUnique({ where: { id: orphan.id } })).toBeNull();
    await expect(media.deleteAsset(keep.id)).rejects.toMatchObject({ status: 409 });
    await catalog.deleteEntity('landing', item);
    expect(await media.deleteAsset(keep.id)).toBe(true);
    expect(await media.readMedia(keep.key, true)).toBeNull();
  }, 20_000);

  it('serializes cleanup against concurrent attachment', async () => {
    const asset = await image();
    await db.asset.update({ where: { id: asset.id }, data: { orphanedAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
    const [attachment, cleanup] = await Promise.allSettled([
      catalog.saveDraft('landing', { kind: 'GALLERY', assetId: asset.id, alt: 'Bersamaan', caption: null, position: 0 }),
      media.cleanupMedia(),
    ]);
    expect(cleanup.status).toBe('fulfilled');
    if (attachment.status === 'fulfilled') {
      expect(await media.readMedia(asset.key, true)).not.toBeNull();
    } else {
      expect(attachment.reason).toMatchObject({ status: 409 });
      expect(await db.asset.findUnique({ where: { id: asset.id } })).toBeNull();
    }
  });
});

import { Prisma } from '@prisma/client';
import { db } from './db';
import type { CategoryInput, ProductInput, StoreInput, LandingInput } from './validation';

type Kind = 'category' | 'product' | 'store' | 'landing';
type Input = CategoryInput | ProductInput | StoreInput | LandingInput;
type Tx = Prisma.TransactionClient;

export class CatalogError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

// The same lock guards cleanup, attachment, and all publication/dependency decisions.
async function locked<T>(kind: Kind, id: string | undefined, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(734892104)::text`;
    const result = await fn(tx);
    const ownerId = id ?? (typeof result === 'string' ? result : undefined);
    if (ownerId) {
      const retiredAt = new Date();
      const unpointed = { draftFor: { is: null }, publishedFor: { is: null }, retiredAt: null };
      if (kind === 'category') await tx.categoryRevision.updateMany({ where: { ...unpointed, categoryId: ownerId }, data: { retiredAt } });
      else if (kind === 'product') await tx.productRevision.updateMany({ where: { ...unpointed, productId: ownerId }, data: { retiredAt } });
      else if (kind === 'store') await tx.storeRevision.updateMany({ where: { ...unpointed, storeId: ownerId }, data: { retiredAt } });
      else await tx.landingItemRevision.updateMany({ where: { ...unpointed, landingItemId: ownerId }, data: { retiredAt } });
    }
    return result;
  });
}

async function checkAssets(tx: Tx, ids: string[]) {
  const unique = [...new Set(ids)];
  if (unique.length !== ids.length) throw new CatalogError(400, 'Foto tidak boleh dipilih lebih dari sekali');
  if (unique.length && await tx.asset.count({ where: { id: { in: unique }, deletingAt: null } }) !== unique.length) {
    throw new CatalogError(409, 'Gambar tidak tersedia; pilih gambar lain');
  }
  if (unique.length) await tx.asset.updateMany({ where: { id: { in: unique } }, data: { orphanedAt: null } });
}

function checkVersion(entity: { draftVersion: number } | null, version: number | undefined) {
  if (!entity) throw new CatalogError(404, 'Data tidak ditemukan');
  if (version === undefined || entity.draftVersion !== version) throw new CatalogError(409, 'Draft telah berubah; muat ulang halaman');
}

export async function saveDraft(kind: Kind, input: Input): Promise<string> {
  return locked(kind, undefined, async (tx) => {
    if (kind === 'category') {
      const data = input as CategoryInput;
      const entity = data.id ? await tx.category.findUnique({ where: { id: data.id } }) : null;
      if (data.id) checkVersion(entity, data.version);
      const id = entity?.id ?? (await tx.category.create({ data: {} })).id;
      const revision = await tx.categoryRevision.create({ data: { categoryId: id, name: data.name, description: data.description } });
      await tx.category.update({ where: { id }, data: { draftRevisionId: revision.id, draftVersion: { increment: 1 } } });
      return id;
    }
    if (kind === 'product') {
      const data = input as ProductInput;
      const entity = data.id ? await tx.product.findUnique({ where: { id: data.id } }) : null;
      if (data.id) checkVersion(entity, data.version);
      if (!await tx.category.findUnique({ where: { id: data.categoryId } })) throw new CatalogError(409, 'Kategori tidak ditemukan');
      await checkAssets(tx, data.assetIds);
      const id = entity?.id ?? (await tx.product.create({ data: {} })).id;
      const revision = await tx.productRevision.create({ data: { productId: id, name: data.name, description: data.description, priceIdr: data.priceIdr, available: data.available, featured: data.featured, categoryId: data.categoryId, images: { create: data.assetIds.map((assetId, position) => ({ assetId, position })) } } });
      await tx.product.update({ where: { id }, data: { draftRevisionId: revision.id, draftVersion: { increment: 1 } } });
      return id;
    }
    if (kind === 'store') {
      const data = input as StoreInput;
      const entity = await tx.store.findUnique({ where: { id: 'store' } });
      if (entity) checkVersion(entity, data.version);
      else if (data.version !== undefined) throw new CatalogError(409, 'Draft telah berubah; muat ulang halaman');
      if (!entity) await tx.store.create({ data: { id: 'store' } });
      const revision = await tx.storeRevision.create({ data: { storeId: 'store', name: data.name, description: data.description, address: data.address, openingHours: data.openingHours, whatsapp: data.whatsapp, instagramUrl: data.instagramUrl, facebookUrl: data.facebookUrl, tiktokUrl: data.tiktokUrl } });
      await tx.store.update({ where: { id: 'store' }, data: { draftRevisionId: revision.id, draftVersion: { increment: 1 } } });
      return 'store';
    }
    const data = input as LandingInput;
    const entity = data.id ? await tx.landingItem.findUnique({ where: { id: data.id } }) : null;
    if (data.id) checkVersion(entity, data.version);
    if (entity && entity.kind !== data.kind) throw new CatalogError(409, 'Jenis gambar tidak dapat diubah');
    await checkAssets(tx, [data.assetId]);
    const id = entity?.id ?? (await tx.landingItem.create({ data: { kind: data.kind } })).id;
    const revision = await tx.landingItemRevision.create({ data: { landingItemId: id, assetId: data.assetId, alt: data.alt, position: data.position, caption: data.caption } });
    await tx.landingItem.update({ where: { id }, data: { draftRevisionId: revision.id, draftVersion: { increment: 1 } } });
    return id;
  });
}

export async function publish(kind: Kind, id: string): Promise<void> {
  await locked(kind, id, async (tx) => {
    if (kind === 'category') {
      const entity = await tx.category.findUnique({ where: { id }, include: { draftRevision: true } });
      if (!entity?.draftRevision) throw new CatalogError(404, 'Draft tidak ditemukan');
      const { name, description } = entity.draftRevision;
      const revision = await tx.categoryRevision.create({ data: { categoryId: id, name, description } });
      await tx.category.update({ where: { id }, data: { publishedRevisionId: revision.id, publishedDraftVersion: entity.draftVersion } });
    } else if (kind === 'product') {
      const entity = await tx.product.findUnique({ where: { id }, include: { draftRevision: { include: { images: { orderBy: { position: 'asc' } }, category: true } } } });
      if (!entity?.draftRevision) throw new CatalogError(404, 'Draft tidak ditemukan');
      const { name, description, priceIdr, available, featured, categoryId, images, category } = entity.draftRevision;
      if (!category.publishedRevisionId) throw new CatalogError(409, 'Publikasikan kategori terlebih dahulu');
      await checkAssets(tx, images.map((image) => image.assetId));
      const revision = await tx.productRevision.create({ data: { productId: id, name, description, priceIdr, available, featured, categoryId, images: { create: images.map(({ assetId, position }) => ({ assetId, position })) } } });
      await tx.product.update({ where: { id }, data: { publishedRevisionId: revision.id, publishedDraftVersion: entity.draftVersion } });
    } else if (kind === 'store') {
      const entity = await tx.store.findUnique({ where: { id: 'store' }, include: { draftRevision: true } });
      if (!entity?.draftRevision) throw new CatalogError(404, 'Draft tidak ditemukan');
      const { name, description, address, openingHours, whatsapp, instagramUrl, facebookUrl, tiktokUrl } = entity.draftRevision;
      const revision = await tx.storeRevision.create({ data: { storeId: 'store', name, description, address, openingHours, whatsapp, instagramUrl, facebookUrl, tiktokUrl } });
      await tx.store.update({ where: { id: 'store' }, data: { publishedRevisionId: revision.id, publishedDraftVersion: entity.draftVersion } });
    } else {
      const entity = await tx.landingItem.findUnique({ where: { id }, include: { draftRevision: true } });
      if (!entity?.draftRevision) throw new CatalogError(404, 'Draft tidak ditemukan');
      const { assetId, alt, position, caption } = entity.draftRevision;
      await checkAssets(tx, [assetId]);
      const revision = await tx.landingItemRevision.create({ data: { landingItemId: id, assetId, alt, position, caption } });
      await tx.landingItem.update({ where: { id }, data: { publishedRevisionId: revision.id, publishedDraftVersion: entity.draftVersion } });
    }
  });
}

export async function unpublish(kind: Kind, id: string): Promise<void> {
  await locked(kind, id, async (tx) => {
    if (kind === 'category') {
      if (!await tx.category.findUnique({ where: { id } })) throw new CatalogError(404, 'Kategori tidak ditemukan');
      if (await tx.product.count({ where: { publishedRevision: { is: { categoryId: id } } } })) throw new CatalogError(409, 'Batalkan publikasi produk dalam kategori ini terlebih dahulu');
      await tx.category.update({ where: { id }, data: { publishedRevisionId: null, publishedDraftVersion: null } });
    } else if (kind === 'product') {
      if (!await tx.product.findUnique({ where: { id } })) throw new CatalogError(404, 'Produk tidak ditemukan');
      await tx.product.update({ where: { id }, data: { publishedRevisionId: null, publishedDraftVersion: null } });
    } else if (kind === 'store') {
      if (!await tx.store.findUnique({ where: { id: 'store' } })) throw new CatalogError(404, 'Profil tidak ditemukan');
      await tx.store.update({ where: { id: 'store' }, data: { publishedRevisionId: null, publishedDraftVersion: null } });
    } else {
      if (!await tx.landingItem.findUnique({ where: { id } })) throw new CatalogError(404, 'Gambar tidak ditemukan');
      await tx.landingItem.update({ where: { id }, data: { publishedRevisionId: null, publishedDraftVersion: null } });
    }
  });
}

export async function deleteEntity(kind: Exclude<Kind, 'store'>, id: string): Promise<void> {
  await locked(kind, id, async (tx) => {
    if (kind === 'category') {
      if (!await tx.category.findUnique({ where: { id } })) throw new CatalogError(404, 'Kategori tidak ditemukan');
      if (await tx.product.count({ where: { OR: [{ draftRevision: { is: { categoryId: id } } }, { publishedRevision: { is: { categoryId: id } } }] } })) throw new CatalogError(409, 'Pindahkan atau hapus produk yang menggunakan kategori ini terlebih dahulu');
      await tx.productRevision.deleteMany({ where: { categoryId: id, draftFor: { is: null }, publishedFor: { is: null } } });
      await tx.category.update({ where: { id }, data: { draftRevisionId: null, publishedRevisionId: null } });
      await tx.category.delete({ where: { id } });
    } else if (kind === 'product') {
      if (!await tx.product.findUnique({ where: { id } })) throw new CatalogError(404, 'Produk tidak ditemukan');
      await tx.product.update({ where: { id }, data: { draftRevisionId: null, publishedRevisionId: null } });
      await tx.product.delete({ where: { id } });
    } else {
      if (!await tx.landingItem.findUnique({ where: { id } })) throw new CatalogError(404, 'Gambar tidak ditemukan');
      await tx.landingItem.update({ where: { id }, data: { draftRevisionId: null, publishedRevisionId: null } });
      await tx.landingItem.delete({ where: { id } });
    }
  });
}

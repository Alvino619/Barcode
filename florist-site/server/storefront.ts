import { db } from "./db";

export type StorefrontImage = { key: string; width: number; height: number };
type Category = { id: string; name: string; description: string };
type Product = { id: string; name: string; description: string; priceIdr: number; available: boolean; featured: boolean; categoryName: string; images: StorefrontImage[] };
type LandingItem = { id: string; alt: string; caption: string | null; position: number; image: StorefrontImage };
type Store = { name: string; description: string; address: string; openingHours: string; whatsapp: string; instagramUrl: string | null; facebookUrl: string | null; tiktokUrl: string | null };
export type StorefrontData = { store: Store | null; categories: Category[]; products: Product[]; banners: LandingItem[]; gallery: LandingItem[] };

const imageSelect = { key: true, width: true, height: true } as const;
const categorySelect = { name: true, description: true } as const;
const storeSelect = { name: true, description: true, address: true, openingHours: true, whatsapp: true, instagramUrl: true, facebookUrl: true, tiktokUrl: true } as const;
const productSelect = {
  name: true, description: true, priceIdr: true, available: true, featured: true, categoryId: true,
  images: { orderBy: { position: "asc" }, select: { asset: { select: imageSelect } } },
} as const;
const landingSelect = { alt: true, caption: true, position: true, asset: { select: imageSelect } } as const;

type RevisionPair<T> = { publishedRevision: T | null; draftRevision?: T | null };
function revision<T>(record: RevisionPair<T>, preview: boolean): T | null {
  return (preview ? record.draftRevision : null) ?? record.publishedRevision;
}

async function loadStorefront(preview: boolean): Promise<StorefrontData> {
  // Published reads never load draft content. Preview falls back to published where no draft exists.
  const [store, categories, products, landing] = preview
    ? await Promise.all([
      db.store.findUnique({ where: { id: "store" }, select: { draftRevision: { select: storeSelect }, publishedRevision: { select: storeSelect } } }),
      db.category.findMany({ select: { id: true, draftRevision: { select: categorySelect }, publishedRevision: { select: categorySelect } } }),
      db.product.findMany({ select: { id: true, draftRevision: { select: productSelect }, publishedRevision: { select: productSelect } } }),
      db.landingItem.findMany({ select: { id: true, kind: true, draftRevision: { select: landingSelect }, publishedRevision: { select: landingSelect } } }),
    ])
    : await Promise.all([
      db.store.findUnique({ where: { id: "store" }, select: { publishedRevision: { select: storeSelect } } }),
      db.category.findMany({ where: { publishedRevisionId: { not: null } }, select: { id: true, publishedRevision: { select: categorySelect } } }),
      db.product.findMany({ where: { publishedRevisionId: { not: null } }, select: { id: true, publishedRevision: { select: productSelect } } }),
      db.landingItem.findMany({ where: { publishedRevisionId: { not: null } }, select: { id: true, kind: true, publishedRevision: { select: landingSelect } } }),
    ]);

  const visibleCategories = categories.flatMap(category => {
    const selected = revision(category, preview);
    return selected ? [{ id: category.id, ...selected }] : [];
  }).sort((a, b) => a.name.localeCompare(b.name, "id") || a.id.localeCompare(b.id));
  const categoryNames = new Map(visibleCategories.map(category => [category.id, category.name]));
  const visibleProducts = products.flatMap(product => {
    const selected = revision(product, preview);
    if (!selected) return [];
    const categoryName = categoryNames.get(selected.categoryId);
    if (categoryName === undefined) return [];
    return [{ id: product.id, name: selected.name, description: selected.description, priceIdr: selected.priceIdr, available: selected.available, featured: selected.featured, categoryName, images: selected.images.map(image => image.asset) }];
  }).sort((a, b) => Number(b.featured) - Number(a.featured) || a.name.localeCompare(b.name, "id") || a.id.localeCompare(b.id));
  const items = landing.flatMap(item => {
    const selected = revision(item, preview);
    return selected ? [{ id: item.id, kind: item.kind, alt: selected.alt, caption: selected.caption, position: selected.position, image: selected.asset }] : [];
  }).sort((a, b) => a.position - b.position || a.id.localeCompare(b.id));

  return {
    store: store ? revision(store, preview) : null,
    categories: visibleCategories,
    products: visibleProducts,
    banners: items.filter(item => item.kind === "BANNER"),
    gallery: items.filter(item => item.kind === "GALLERY"),
  };
}

export function loadPublicStorefront(): Promise<StorefrontData> {
  return loadStorefront(false);
}

// The caller must authenticate and disable caching before calling this helper.
export function loadPreviewStorefront(): Promise<StorefrontData> {
  return loadStorefront(true);
}

import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max, `Maksimal ${max} karakter`);
const required = (max: number) => text(max).min(1, 'Wajib diisi');
const id = z.string().min(1).max(128);
const version = z.coerce.number().int().nonnegative();
const optionalUrl = z.string().trim().max(2048).refine((value) => {
  if (!value) return true;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}, 'Gunakan URL HTTPS yang valid').transform((value) => value || null);
const identity = { id: id.optional(), version: version.optional() };

export const categorySchema = z.object({ ...identity, name: required(150), description: text(5000) });
export const productSchema = z.object({ ...identity, name: required(150), description: text(5000), priceIdr: z.coerce.number().int().min(0).max(2147483647), available: z.boolean(), featured: z.boolean(), categoryId: id, assetIds: z.array(id).max(30) });
export const storeSchema = z.object({ ...identity, name: required(150), description: text(5000), address: text(1000), openingHours: text(500), whatsapp: text(20).refine((s) => !s || /^[1-9]\d{6,14}$/.test(s), 'Gunakan nomor internasional tanpa tanda + atau spasi'), instagramUrl: optionalUrl, facebookUrl: optionalUrl, tiktokUrl: optionalUrl });
export const landingSchema = z.object({ ...identity, kind: z.enum(['BANNER', 'GALLERY']), assetId: id, alt: required(250), position: z.coerce.number().int().min(0).max(2147483647), caption: text(1000).transform((s) => s || null) });
export const entityIdSchema = id;

export type CategoryInput = z.infer<typeof categorySchema>;
export type ProductInput = z.infer<typeof productSchema>;
export type StoreInput = z.infer<typeof storeSchema>;
export type LandingInput = z.infer<typeof landingSchema>;

import { z } from 'zod';
import { requireAdmin } from '@/server/auth';
import { assertSameOrigin, enforceMutationLimit, SecurityError } from '@/server/security';
import { CatalogError, saveDraft } from '@/server/catalog';
import { categorySchema, productSchema, storeSchema, landingSchema } from '@/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const limit = 256 * 1024;

async function readForm(request: Request): Promise<URLSearchParams> {
  if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/x-www-form-urlencoded')) {
    throw new SecurityError(415, 'Gunakan formulir yang valid.');
  }
  const length = request.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > limit) throw new SecurityError(413, 'Formulir terlalu besar.');
  if (!request.body) throw new SecurityError(400, 'Formulir kosong.');
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw new SecurityError(413, 'Formulir terlalu besar.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return new URLSearchParams(Buffer.concat(chunks, size).toString('utf8'));
}

export async function POST(request: Request, { params }: { params: Promise<{ kind: string }> }) {
  try {
    await assertSameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationLimit(admin.id);
    const { kind } = await params;
    if (!['category', 'product', 'store', 'landing'].includes(kind)) throw new SecurityError(404, 'Data tidak ditemukan.');
    const form = await readForm(request);
    const value = (key: string) => form.get(key) ?? '';
    const identity = { id: value('id') || undefined, version: value('version') || undefined };
    const checked = (key: string) => value(key) === 'on' || value(key) === 'true';
    let id: string;
    if (kind === 'category') id = await saveDraft('category', categorySchema.parse({ ...identity, name: value('name'), description: value('description') }));
    else if (kind === 'product') id = await saveDraft('product', productSchema.parse({ ...identity, name: value('name'), description: value('description'), priceIdr: value('priceIdr') || undefined, available: checked('available'), featured: checked('featured'), categoryId: value('categoryId'), assetIds: form.getAll('assetIds') }));
    else if (kind === 'store') id = await saveDraft('store', storeSchema.parse({ ...identity, name: value('name'), description: value('description'), address: value('address'), openingHours: value('openingHours'), whatsapp: value('whatsapp'), instagramUrl: value('instagramUrl'), facebookUrl: value('facebookUrl'), tiktokUrl: value('tiktokUrl') }));
    else id = await saveDraft('landing', landingSchema.parse({ ...identity, kind: value('kind'), assetId: value('assetId'), alt: value('alt'), position: value('position') || undefined, caption: value('caption') }));
    return Response.json({ ok: true, id }, { headers });
  } catch (error) {
    if (error instanceof z.ZodError) {
      const fieldErrors: Record<string, string[]> = {};
      for (const issue of error.issues) (fieldErrors[String(issue.path[0] ?? 'form')] ??= []).push(issue.message);
      return Response.json({ ok: false, error: 'Periksa kembali isian Anda', fieldErrors }, { status: 400, headers });
    }
    if (error instanceof CatalogError || error instanceof SecurityError) return Response.json({ ok: false, error: error.message }, { status: error.status, headers });
    return Response.json({ ok: false, error: 'Terjadi kesalahan. Silakan coba lagi.' }, { status: 500, headers });
  }
}

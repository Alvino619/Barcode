import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireAdmin } from '@/server/auth';
import { assertSameOrigin, enforceMutationLimit, SecurityError } from '@/server/security';
import { CatalogError, publish, unpublish, deleteEntity } from '@/server/catalog';
import { entityIdSchema } from '@/server/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const kindSchema = z.enum(['category', 'product', 'store', 'landing']);
const modeSchema = z.enum(['publish', 'unpublish', 'delete']);

export async function POST(request: Request, { params }: { params: Promise<{ kind: string; mode: string; id: string }> }) {
  try {
    await assertSameOrigin(request);
    const admin = await requireAdmin();
    await enforceMutationLimit(admin.id);
    const raw = await params;
    const kind = kindSchema.safeParse(raw.kind);
    const mode = modeSchema.safeParse(raw.mode);
    if (!kind.success || !mode.success || (kind.data === 'store' && (raw.id !== 'store' || mode.data === 'delete'))) {
      return Response.json({ ok: false, error: 'Data tidak ditemukan.' }, { status: 404, headers });
    }
    const id = entityIdSchema.parse(raw.id);
    if (mode.data === 'publish') await publish(kind.data, id);
    else if (mode.data === 'unpublish') await unpublish(kind.data, id);
    else if (kind.data !== 'store') await deleteEntity(kind.data, id);
    try {
      revalidatePath('/');
    } catch {
      return Response.json({ ok: true, id, warning: 'Perubahan berhasil, tetapi penyegaran katalog tertunda. Katalog akan diperbarui ketika regenerasi berhasil.' }, { headers });
    }
    return Response.json({ ok: true, id }, { headers });
  } catch (error) {
    if (error instanceof z.ZodError) return Response.json({ ok: false, error: 'Periksa kembali isian Anda' }, { status: 400, headers });
    if (error instanceof CatalogError || error instanceof SecurityError) return Response.json({ ok: false, error: error.message }, { status: error.status, headers });
    return Response.json({ ok: false, error: 'Terjadi kesalahan. Silakan coba lagi.' }, { status: 500, headers });
  }
}

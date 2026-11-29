import { z } from 'zod';
import { requireAdmin } from '@/server/auth';
import { enforceMutationLimit, enforceUploadLimit, assertSameOrigin, SecurityError } from '@/server/security';
import { deleteAsset, MAX_IMAGE_SIZE, MediaError, saveUpload } from '@/server/media';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const MAX_BODY_SIZE = MAX_IMAGE_SIZE + 64 * 1024;

function errorResponse(error: unknown): Response {
  if (error instanceof SecurityError || error instanceof MediaError) {
    return Response.json({ error: error.message }, { status: error.status, headers: { 'Cache-Control': 'no-store' } });
  }
  return Response.json({ error: 'Terjadi kesalahan server.' }, { status: 500, headers: { 'Cache-Control': 'no-store' } });
}

async function authorize(request: Request, upload = false) {
  await assertSameOrigin(request);
  const admin = await requireAdmin();
  await enforceMutationLimit(admin.id);
  if (upload) await enforceUploadLimit(admin.id);
}

async function readLimited(request: Request, limit: number): Promise<Buffer> {
  const declared = request.headers.get('content-length');
  if (declared && /^\d+$/.test(declared) && Number(declared) > limit) throw new MediaError(413, 'Ukuran unggahan terlalu besar.');
  if (!request.body) throw new MediaError(400, 'Unggahan kosong.');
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
        throw new MediaError(413, 'Ukuran unggahan terlalu besar.');
      }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

export async function POST(request: Request) {
  try {
    await authorize(request, true);
    const contentType = request.headers.get('content-type');
    if (!contentType?.toLowerCase().startsWith('multipart/form-data;')) throw new MediaError(415, 'Gunakan formulir unggahan gambar.');
    const body = await readLimited(request, MAX_BODY_SIZE);
    let form: FormData;
    try { form = await new Response(new Uint8Array(body), { headers: { 'Content-Type': contentType } }).formData(); }
    catch { throw new MediaError(400, 'Formulir unggahan tidak valid.'); }
    const entries = [...form.entries()];
    const file = form.get('file');
    if (entries.length !== 1 || !(file instanceof File)) throw new MediaError(400, 'Pilih satu file gambar.');
    if (file.size > MAX_IMAGE_SIZE) throw new MediaError(413, 'Ukuran gambar maksimal 8 MiB.');
    const asset = await saveUpload(Buffer.from(await file.arrayBuffer()));
    return Response.json(asset, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}

export async function DELETE(request: Request) {
  try {
    await authorize(request);
    if (!request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) throw new MediaError(415, 'Gunakan permintaan JSON.');
    const bytes = await readLimited(request, 4096);
    let input: unknown;
    try { input = JSON.parse(bytes.toString('utf8')); } catch { throw new MediaError(400, 'Permintaan tidak valid.'); }
    const parsed = z.object({ id: z.string().min(1).max(128) }).strict().safeParse(input);
    if (!parsed.success) throw new MediaError(400, 'ID gambar tidak valid.');
    const deleted = await deleteAsset(parsed.data.id);
    if (!deleted) throw new MediaError(404, 'Gambar tidak ditemukan.');
    return Response.json({ deleted: true }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) { return errorResponse(error); }
}

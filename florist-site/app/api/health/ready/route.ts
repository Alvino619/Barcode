import { constants } from 'node:fs';
import { access, stat } from 'node:fs/promises';
import path from 'node:path';
import { db } from '@/server/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  try {
    const dir = process.env.FLORIST_MEDIA_DIR;
    if (!dir || !path.isAbsolute(dir)) throw new Error('Media directory is not configured');
    const info = await stat(dir);
    if (!info.isDirectory()) throw new Error('Media path is not a directory');
    await Promise.all([access(dir, constants.R_OK | constants.W_OK), db.$queryRaw`SELECT 1`]);
    return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}

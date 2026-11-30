import { workflowSessionScope } from "@/server/workflow-session";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const scope = await workflowSessionScope();
    return Response.json({ scope }, { status: scope ? 200 : 401, headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return Response.json({ error: "Tidak dapat memeriksa sesi." }, { status: 503, headers: { "Cache-Control": "private, no-store" } });
  }
}

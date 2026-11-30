import { createHash } from "node:crypto";
import { cookies } from "next/headers";
import { getAdmin } from "./auth";

// Domain separation prevents this public fingerprint from being the token or
// its database hash. A fresh login receives a fresh recovery namespace.
export async function workflowSessionScope(): Promise<string | null> {
  const admin = await getAdmin();
  if (!admin) return null;
  const token = (await cookies()).get("florist_session")?.value;
  if (!token) return null;
  return createHash("sha256").update("florist-draft-recovery:").update(admin.id).update(":").update(token).digest("hex");
}

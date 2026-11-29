import Storefront from "@/components/storefront";
import { loadPreviewStorefront } from "@/server/storefront";
import { requireAdmin } from "@/server/auth";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function PreviewPage() {
  await requireAdmin();
  const data = await loadPreviewStorefront();
  return <><p>Pratinjau draft tersimpan. <a href="/admin">Kembali ke admin</a></p><div className="storefront-preview"><Storefront data={data} /></div></>;
}

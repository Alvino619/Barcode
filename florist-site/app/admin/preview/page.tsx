import Link from "next/link";
import Storefront from "@/components/storefront";
import { loadPreviewStorefront } from "@/server/storefront";
import { requireAdmin } from "@/server/auth";

export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

export default async function PreviewPage() {
  await requireAdmin();
  const data = await loadPreviewStorefront();
  return <div className="admin-page">
    <header className="page-header">
      <div>
        <h1>Pratinjau toko</h1>
        <p className="page-intro">Menampilkan draft yang sudah disimpan. Perubahan yang belum disimpan tidak terlihat di sini; pratinjau tidak mempublikasikan perubahan.</p>
      </div>
      <Link className="button button-secondary" href="/admin">Kembali ke admin</Link>
    </header>
    <div className="preview-frame">
      <div className="storefront-preview"><Storefront data={data} /></div>
    </div>
  </div>;
}

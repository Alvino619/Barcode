import Link from "next/link";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";

export default async function AdminPage() {
  await requireAdmin();
  const [products, categories, media] = await Promise.all([db.product.count(), db.category.count(), db.landingItem.count()]);
  return <div className="admin-page">
    <header className="page-header"><div><h1>Ringkasan katalog</h1><p className="page-intro">Kelola isi toko, tinjau draft, lalu publikasikan saat sudah siap.</p></div><Link className="button button-secondary" href="/admin/preview">Lihat pratinjau</Link></header>
    <div className="card-grid">
      <Link className="metric-card" href="/admin/products"><span>Produk</span><strong>{products}</strong><span>Kelola produk →</span></Link>
      <Link className="metric-card" href="/admin/categories"><span>Kategori</span><strong>{categories}</strong><span>Kelola kategori →</span></Link>
      <Link className="metric-card" href="/admin/media"><span>Banner dan galeri</span><strong>{media}</strong><span>Kelola media →</span></Link>
    </div>
    <section className="panel"><div className="panel-header"><h2>Mulai mengelola toko</h2></div><div className="panel-body"><p>Buat kategori sebelum menambahkan produk. Perubahan draft tidak tampil di toko hingga dipublikasikan.</p><div className="admin-actions"><Link className="button button-primary" href="/admin/products/new">Tambah produk</Link><Link className="button button-secondary" href="/admin/store">Edit profil toko</Link></div></div></section>
  </div>;
}

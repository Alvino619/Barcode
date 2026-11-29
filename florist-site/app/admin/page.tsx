import Link from "next/link";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";

export default async function AdminPage() {
  await requireAdmin();
  const [products, categories, media] = await Promise.all([db.product.count(), db.category.count(), db.landingItem.count()]);
  return <><h1>Ringkasan katalog</h1><p>Kelola draft, lihat pratinjau, lalu publikasikan perubahan ke halaman toko.</p><ul><li><Link href="/admin/products">Produk ({products})</Link></li><li><Link href="/admin/categories">Kategori ({categories})</Link></li><li><Link href="/admin/media">Banner dan galeri ({media})</Link></li><li><Link href="/admin/store">Profil toko</Link></li></ul><Link href="/admin/preview">Lihat pratinjau draft tersimpan</Link></>;
}

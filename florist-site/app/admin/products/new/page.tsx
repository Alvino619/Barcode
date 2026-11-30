import Link from "next/link";
import { ProductForm } from "../product-form";
import { requireAdmin } from "@/server/auth";
export default async function NewProductPage() {
  await requireAdmin();
  return <div className="admin-page"><header className="page-header"><div><Link href="/admin/products">← Kembali ke produk</Link><h1>Tambah produk</h1><p className="page-intro">Simpan produk sebagai draft sebelum melihat pratinjau dan mempublikasikannya.</p></div></header><section className="panel"><div className="panel-header"><h2>Detail produk</h2></div><div className="panel-body"><ProductForm /></div></section></div>;
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { ProductForm } from "../product-form";
import { Controls, Status } from "../../controls";
import { publishProduct, unpublishProduct, deleteProduct } from "../../actions";
export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params; const product = await db.product.findUnique({ where: { id }, include: { draftRevision: true } });
  if (!product || !product.draftRevision) notFound();
  return <div className="admin-page">
    <header className="page-header"><div><Link href="/admin/products">← Kembali ke produk</Link><h1>{product.draftRevision.name}</h1><p className="page-intro">Edit draft produk dan publikasikan saat siap.</p><Status entity={product} /></div><Link className="button button-secondary" href="/admin/preview">Lihat pratinjau</Link></header>
    <section className="panel"><div className="panel-header"><h2>Detail produk</h2></div><div className="panel-body"><ProductForm id={id} /></div></section>
    <section className="panel"><div className="panel-header"><h2>Publikasi</h2></div><div className="panel-body"><p>Pratinjau hanya menampilkan draft yang sudah disimpan.</p><Controls id={id} published={!!product.publishedRevisionId} publish={publishProduct} unpublish={unpublishProduct} remove={deleteProduct} afterDelete="/admin/products" /></div></section>
  </div>;
}

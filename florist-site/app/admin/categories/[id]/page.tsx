import Link from "next/link";
import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { publishCategory, unpublishCategory, deleteCategory } from "../../actions";
import { Form, Field } from "../../forms";
import { Controls, Status } from "../../controls";

export default async function CategoryPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params; const item = await db.category.findUnique({ where: { id }, include: { draftRevision: true } });
  if (!item || !item.draftRevision) notFound();
  return <div className="admin-page">
    <header className="page-header"><div><Link href="/admin/categories">← Kembali ke kategori</Link><h1>{item.draftRevision.name}</h1><p className="page-intro">Edit draft kategori dan publikasikan saat siap.</p><Status entity={item} /></div><Link className="button button-secondary" href="/admin/preview">Lihat pratinjau</Link></header>
    <section className="panel"><div className="panel-header"><h2>Detail kategori</h2></div><div className="panel-body"><Form draftKind="category"><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={item.draftVersion} /><Field name="name" label="Nama" defaultValue={item.draftRevision.name} required /><Field name="description" label="Deskripsi" type="textarea" defaultValue={item.draftRevision.description} /></Form></div></section>
    <section className="panel"><div className="panel-header"><h2>Publikasi</h2></div><div className="panel-body"><p>Pratinjau hanya menampilkan draft yang sudah disimpan.</p><Controls id={id} published={!!item.publishedRevisionId} publish={publishCategory} unpublish={unpublishCategory} remove={deleteCategory} afterDelete="/admin/categories" /></div></section>
  </div>;
}

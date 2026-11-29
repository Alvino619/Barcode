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
  return <><h1>Edit kategori</h1><p><Status entity={item} /></p><Form draftKind="category"><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={item.draftVersion} /><Field name="name" label="Nama" defaultValue={item.draftRevision.name} required /><Field name="description" label="Deskripsi" type="textarea" defaultValue={item.draftRevision.description} /></Form><p><a href="/admin/preview">Pratinjau draft tersimpan</a></p><Controls id={id} published={!!item.publishedRevisionId} publish={publishCategory} unpublish={unpublishCategory} remove={deleteCategory} afterDelete="/admin/categories" /></>;
}

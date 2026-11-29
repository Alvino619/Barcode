import Link from "next/link";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { publishCategory, unpublishCategory, deleteCategory } from "../actions";
import { Form, Field } from "../forms";
import { Controls, NextPage, Search, Status } from "../controls";

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  await requireAdmin();
  const { q = "", cursor } = await searchParams;
  const items = await db.category.findMany({ where: q ? { draftRevision: { name: { contains: q, mode: "insensitive" } } } : undefined, include: { draftRevision: true }, orderBy: { id: "asc" }, take: 26, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
  const more = items.length > 25; const page = items.slice(0, 25);
  return <><h1>Kategori</h1><h2>Tambah kategori</h2><Form draftKind="category" redirectBase="/admin/categories"><Field name="name" label="Nama" required /><Field name="description" label="Deskripsi" type="textarea" /></Form><h2>Daftar kategori</h2><Search value={q} label="Cari kategori" />{page.length === 0 ? <p>Belum ada kategori.</p> : <ul className="admin-list">{page.map((item) => <li key={item.id}><Link href={`/admin/categories/${item.id}`}>{item.draftRevision?.name ?? "Kategori"}</Link> — <Status entity={item} /><Controls id={item.id} published={!!item.publishedRevisionId} publish={publishCategory} unpublish={unpublishCategory} remove={deleteCategory} /></li>)}</ul>}<NextPage cursor={more ? page[page.length - 1]?.id : undefined} q={q} /></>;
}

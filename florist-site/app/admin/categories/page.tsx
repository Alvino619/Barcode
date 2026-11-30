import Link from "next/link";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { publishCategory, unpublishCategory, deleteCategory } from "../actions";
import { Form, Field } from "../forms";
import { Controls, Search, Status } from "../controls";

export default async function CategoriesPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string; direction?: string }> }) {
  await requireAdmin();
  const { q = "", cursor, direction } = await searchParams;
  const backwards = direction === "prev" && !!cursor;
  const filter = q ? { draftRevision: { name: { contains: q, mode: "insensitive" as const } } } : {};
  const items = await db.category.findMany({ where: { ...filter, ...(cursor ? { id: backwards ? { lt: cursor } : { gt: cursor } } : {}) }, include: { draftRevision: true }, orderBy: { id: backwards ? "desc" : "asc" }, take: 25 });
  const page = backwards ? items.reverse() : items;
  const [before, after] = page.length ? await Promise.all([
    db.category.findFirst({ where: { ...filter, id: { lt: page[0].id } }, select: { id: true } }),
    db.category.findFirst({ where: { ...filter, id: { gt: page[page.length - 1].id } }, select: { id: true } }),
  ]) : [null, null];
  const pageHref = (id: string, dir: "prev" | "next") => `?${new URLSearchParams({ ...(q ? { q } : {}), cursor: id, direction: dir })}`;
  return <div className="admin-page">
    <header className="page-header"><div><h1>Kategori</h1><p className="page-intro">Kelompokkan produk agar katalog mudah dijelajahi.</p></div></header>
    <section className="panel"><div className="panel-header"><h2>Tambah kategori</h2></div><div className="panel-body"><Form draftKind="category" redirectBase="/admin/categories"><Field name="name" label="Nama" required /><Field name="description" label="Deskripsi" type="textarea" /></Form></div></section>
    <section className="panel"><div className="panel-header"><h2>Daftar kategori</h2><div className="toolbar"><Search value={q} label="Cari kategori" /></div></div>
      {page.length === 0 ? <div className="empty-state"><p>{q ? "Tidak ada kategori yang cocok dengan pencarian." : cursor ? "Tidak ada kategori di halaman ini." : "Belum ada kategori. Tambahkan kategori pertama melalui formulir di atas."}</p>{cursor && <Link href={q ? `?${new URLSearchParams({ q })}` : "/admin/categories"}>Kembali ke halaman pertama</Link>}</div> :
        <ul className="data-list">{page.map((item) => <li className="data-row" key={item.id}><div><Link href={`/admin/categories/${item.id}`}>{item.draftRevision?.name ?? "Kategori"}</Link>{item.draftRevision?.description && <p>{item.draftRevision.description}</p>}</div><Status entity={item} /><Controls id={item.id} published={!!item.publishedRevisionId} publish={publishCategory} unpublish={unpublishCategory} remove={deleteCategory} /></li>)}</ul>}
      {(before || after) && <nav className="toolbar" aria-label="Halaman kategori">{before && <Link className="button button-secondary" href={pageHref(page[0].id, "prev")}>Halaman sebelumnya</Link>}{after && <Link className="button button-secondary" href={pageHref(page[page.length - 1].id, "next")}>Halaman berikutnya</Link>}</nav>}
    </section>
  </div>;
}

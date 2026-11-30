import Link from "next/link";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { publishProduct, unpublishProduct, deleteProduct } from "../actions";
import { Controls, Search, Status } from "../controls";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string; direction?: string }> }) {
  await requireAdmin();
  const { q = "", cursor, direction } = await searchParams;
  const backwards = direction === "prev" && !!cursor;
  const filter = q ? { draftRevision: { name: { contains: q, mode: "insensitive" as const } } } : {};
  const items = await db.product.findMany({
    where: { ...filter, ...(cursor ? { id: backwards ? { lt: cursor } : { gt: cursor } } : {}) },
    include: { draftRevision: { include: { category: { include: { draftRevision: true } }, images: { orderBy: { position: "asc" }, take: 1, include: { asset: true } } } } },
    orderBy: { id: backwards ? "desc" : "asc" }, take: 25,
  });
  const page = backwards ? items.reverse() : items;
  const [before, after] = page.length ? await Promise.all([
    db.product.findFirst({ where: { ...filter, id: { lt: page[0].id } }, select: { id: true } }),
    db.product.findFirst({ where: { ...filter, id: { gt: page[page.length - 1].id } }, select: { id: true } }),
  ]) : [null, null];
  const pageHref = (id: string, dir: "prev" | "next") => `?${new URLSearchParams({ ...(q ? { q } : {}), cursor: id, direction: dir })}`;
  return <div className="admin-page">
    <header className="page-header"><div><h1>Produk</h1><p className="page-intro">Kelola produk dan status publikasinya.</p></div><Link className="button button-primary" href="/admin/products/new">Tambah produk</Link></header>
    <section className="panel"><div className="panel-header"><h2>Daftar produk</h2><div className="toolbar"><Search value={q} label="Cari produk" /></div></div>
      {page.length === 0 ? <div className="empty-state"><p>{q ? "Tidak ada produk yang cocok dengan pencarian." : cursor ? "Tidak ada produk di halaman ini." : "Belum ada produk."}</p>{cursor ? <Link href={q ? `?${new URLSearchParams({ q })}` : "/admin/products"}>Kembali ke halaman pertama</Link> : !q && <Link className="button button-secondary" href="/admin/products/new">Tambah produk pertama</Link>}</div> :
        <ul className="data-list">{page.map((item) => { const draft = item.draftRevision; const image = draft?.images[0]?.asset; return <li className="data-row" key={item.id}>
          {image && <img className="catalog-thumbnail" src={`/media/${image.key}`} alt="" width={64} height={64} />}
          <div><Link href={`/admin/products/${item.id}`}>{draft?.name ?? "Produk"}</Link><p>{draft?.category.draftRevision?.name ?? "Kategori"} · {draft ? new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(draft.priceIdr) : "—"}</p>{draft && !draft.available && <p>Tidak tersedia</p>}</div>
          <Status entity={item} /><Controls id={item.id} published={!!item.publishedRevisionId} publish={publishProduct} unpublish={unpublishProduct} remove={deleteProduct} />
        </li>; })}</ul>}
      {(before || after) && <nav className="toolbar" aria-label="Halaman produk">{before && <Link className="button button-secondary" href={pageHref(page[0].id, "prev")}>Halaman sebelumnya</Link>}{after && <Link className="button button-secondary" href={pageHref(page[page.length - 1].id, "next")}>Halaman berikutnya</Link>}</nav>}
    </section>
  </div>;
}

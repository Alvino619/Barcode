import Link from "next/link";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { publishProduct, unpublishProduct, deleteProduct } from "../actions";
import { Controls, NextPage, Search, Status } from "../controls";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ q?: string; cursor?: string }> }) {
  await requireAdmin();
  const { q = "", cursor } = await searchParams;
  const items = await db.product.findMany({ where: q ? { draftRevision: { name: { contains: q, mode: "insensitive" } } } : undefined, include: { draftRevision: true }, orderBy: { id: "asc" }, take: 26, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
  const more = items.length > 25; const page = items.slice(0, 25);
  return <><h1>Produk</h1><p><Link href="/admin/products/new">Tambah produk</Link></p><Search value={q} label="Cari produk" />{page.length === 0 ? <p>Belum ada produk.</p> : <ul className="admin-list">{page.map((item) => <li key={item.id}><Link href={`/admin/products/${item.id}`}>{item.draftRevision?.name ?? "Produk"}</Link> — <Status entity={item} /><Controls id={item.id} published={!!item.publishedRevisionId} publish={publishProduct} unpublish={unpublishProduct} remove={deleteProduct} /></li>)}</ul>}<NextPage cursor={more ? page[page.length - 1]?.id : undefined} q={q} /></>;
}

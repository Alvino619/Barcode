import Link from "next/link";
import { db } from "@/server/db";
import { Checkbox, Field, Form, Images } from "../forms";

export async function ProductForm({ id }: { id?: string }) {
  const [product, categories] = await Promise.all([
    id ? db.product.findUnique({ where: { id }, include: { draftRevision: { include: { images: { orderBy: { position: "asc" }, include: { asset: true } } } } } }) : null,
    db.category.findMany({ include: { draftRevision: true }, orderBy: { id: "asc" } }),
  ]);
  if (id && (!product || !product.draftRevision)) return null;
  const draft = product?.draftRevision;
  return <>{categories.length === 0 && <p className="field-hint">Buat <Link href="/admin/categories">kategori</Link> terlebih dahulu sebelum menambahkan produk.</p>}<Form draftKind="product" redirectBase={id ? undefined : "/admin/products"}>{id && <><input type="hidden" name="id" value={id} /><input type="hidden" name="version" value={product?.draftVersion} /></>}
    <Field name="name" label="Nama produk" defaultValue={draft?.name} required /><Field name="description" label="Deskripsi" type="textarea" defaultValue={draft?.description} /><Field name="priceIdr" label="Harga (rupiah)" type="number" defaultValue={draft?.priceIdr ?? 0} required />
    <Field name="categoryId" label="Kategori" defaultValue={draft?.categoryId} required><option value="">Pilih kategori</option>{categories.map((category) => <option value={category.id} key={category.id}>{category.draftRevision?.name ?? "Kategori"}{!category.publishedRevisionId ? " (belum dipublikasikan)" : ""}</option>)}</Field>
    <Checkbox name="available" label="Tersedia" checked={draft?.available ?? true} /><Checkbox name="featured" label="Produk unggulan" checked={draft?.featured} /><Images initial={draft?.images.map(({ asset }) => ({ id: asset.id, key: asset.key }))} />
  </Form></>;
}

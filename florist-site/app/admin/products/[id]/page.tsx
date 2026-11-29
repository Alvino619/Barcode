import { notFound } from "next/navigation";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { ProductForm } from "../product-form";
import { Controls, Status } from "../../controls";
import { publishProduct, unpublishProduct, deleteProduct } from "../../actions";
export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params; const product = await db.product.findUnique({ where: { id } });
  if (!product) notFound();
  return <><h1>Edit produk</h1><p><Status entity={product} /></p><ProductForm id={id} /><p><a href="/admin/preview">Pratinjau draft tersimpan</a></p><Controls id={id} published={!!product.publishedRevisionId} publish={publishProduct} unpublish={unpublishProduct} remove={deleteProduct} afterDelete="/admin/products" /></>;
}

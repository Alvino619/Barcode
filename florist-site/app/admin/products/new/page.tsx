import { ProductForm } from "../product-form";
import { requireAdmin } from "@/server/auth";
export default async function NewProductPage() { await requireAdmin(); return <><h1>Tambah produk</h1><ProductForm /></>; }

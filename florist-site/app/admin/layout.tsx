import Link from "next/link";
import { redirect } from "next/navigation";
import { getAdmin } from "@/server/auth";
import { logoutAction } from "../login/actions";
import "./admin.css";

export const dynamic = "force-dynamic";
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await getAdmin();
  if (!admin) redirect("/login");
  return <div className="admin-shell"><header><nav aria-label="Navigasi admin"><Link href="/admin">Ringkasan</Link><Link href="/admin/products">Produk</Link><Link href="/admin/categories">Kategori</Link><Link href="/admin/store">Profil toko</Link><Link href="/admin/media">Banner dan galeri</Link><Link href="/admin/preview">Pratinjau</Link><form action={logoutAction}><button type="submit">Keluar</button></form></nav></header><main>{children}</main></div>;
}

import { redirect } from "next/navigation";
import { getAdmin } from "@/server/auth";
import { Form, Field } from "../admin/forms";
import { loginAction } from "./actions";
import "../admin/admin.css";

export const dynamic = "force-dynamic";
export default async function LoginPage() {
  if (await getAdmin()) redirect("/admin");
  return <main className="admin-context admin-login"><div className="login-card"><div className="login-brand"><span className="admin-brand-mark" aria-hidden="true">✿</span><span>Florist <small>RUANG PENGELOLAAN</small></span></div><div className="login-heading"><span className="login-eyebrow">SELAMAT DATANG</span><h1>Masuk ke admin</h1><p>Kelola katalog dan halaman toko Anda dalam satu tempat.</p></div><Form action={loginAction} submit="Masuk" redirectTo="/admin"><Field name="email" label="Email" type="email" required /><Field name="password" label="Kata sandi" type="password" required /></Form><p className="login-footer">Ruang khusus pengelolaan toko</p></div></main>;
}

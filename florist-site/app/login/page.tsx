import { redirect } from "next/navigation";
import { getAdmin } from "@/server/auth";
import { Form, Field } from "../admin/forms";
import { loginAction } from "./actions";
import "../admin/admin.css";

export const dynamic = "force-dynamic";
export default async function LoginPage() {
  if (await getAdmin()) redirect("/admin");
  return <div className="admin-shell"><main><h1>Masuk admin</h1><Form action={loginAction} submit="Masuk" redirectTo="/admin"><Field name="email" label="Email" type="email" required /><Field name="password" label="Kata sandi" type="password" required /></Form></main></div>;
}

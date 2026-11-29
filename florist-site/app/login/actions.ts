"use server";

import { login, logout } from "@/server/auth";
import { redirect } from "next/navigation";
import { SecurityError } from "@/server/security";

export async function loginAction(data: FormData) {
  const email = data.get("email");
  const password = data.get("password");
  if (typeof email !== "string" || typeof password !== "string" || !email || !password) return { ok: false, error: "Email dan kata sandi wajib diisi." };
  try {
    if (!await login(email, password)) return { ok: false, error: "Email atau kata sandi tidak benar." };
  } catch (error) {
    if (error instanceof SecurityError && error.status === 429) return { ok: false, error: "Terlalu banyak percobaan. Silakan coba lagi nanti." };
    return { ok: false, error: "Tidak dapat masuk. Periksa kembali permintaan Anda." };
  }
  return { ok: true };
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

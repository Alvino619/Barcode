"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

type Result = { ok: boolean; error?: string; fieldErrors?: Record<string, string[]>; warning?: string; id?: string };
type Action = (data: FormData) => Promise<Result>;
const Errors = createContext<{ errors: Record<string, string[]>; prefix: string }>({ errors: {}, prefix: "" });

export function Form({ action, endpoint, draftKind, children, submit = "Simpan draft", confirm, redirectBase, redirectTo, resetOnSuccess }: { action?: Action; endpoint?: string; draftKind?: "category" | "product" | "store" | "landing"; children?: ReactNode; submit?: string; confirm?: string; redirectBase?: string; redirectTo?: string; resetOnSuccess?: boolean }) {
  const router = useRouter();
  const prefix = useId();
  const [state, run, pending] = useActionState(async (_: Result, data: FormData): Promise<Result> => {
    if (draftKind || endpoint) {
      try {
        const body = new URLSearchParams();
        for (const [key, value] of data) if (typeof value === "string") body.append(key, value);
        const response = await fetch(endpoint ?? `/api/drafts/${draftKind}`, { method: "POST", body });
        return await response.json() as Result;
      } catch {
        return { ok: false, error: "Tidak dapat mengirim formulir. Silakan coba lagi." };
      }
    }
    if (!action) return { ok: false, error: "Formulir tidak valid." };
    return action(data);
  }, { ok: false });
  const resetKey = useRef<string | undefined>(undefined);
  if (resetOnSuccess && state.ok && state.id) resetKey.current = state.id;
  useEffect(() => {
    if (state.ok) {
      if (state.warning) return;
      if (redirectTo) router.push(redirectTo);
      else if (redirectBase && state.id) router.push(`${redirectBase}/${state.id}`);
      else router.refresh();
    }
  }, [state, router, redirectBase, redirectTo]);
  return <form method="post" action={endpoint ?? (draftKind ? `/api/drafts/${draftKind}` : undefined)} onSubmit={(event) => { event.preventDefault(); if (confirm && !window.confirm(confirm)) return; const data = new FormData(event.currentTarget); startTransition(() => run(data)); }}>
    <Errors.Provider key={resetKey.current} value={{ errors: state.fieldErrors ?? {}, prefix }}>{children}</Errors.Provider>
    <div role="status" aria-live="polite">{state.ok && (state.warning || "Berhasil disimpan.")}</div>
    {(state.error || state.fieldErrors) && <div role="alert"><p>{state.error || "Periksa kembali isian berikut:"}</p>{state.fieldErrors && <ul>{Object.entries(state.fieldErrors).flatMap(([field, messages]) => messages.map((message, index) => <li key={`${field}-${index}`}><a href={`#${prefix}-field-${field}`}>{field}: {message}</a></li>))}</ul>}</div>}
    <button disabled={pending} type="submit">{pending ? "Memproses…" : submit}</button>
  </form>;
}

export function Field({ name, label, defaultValue, type = "text", required, maxLength, children }: { name: string; label: string; defaultValue?: string | number | null; type?: string; required?: boolean; maxLength?: number; children?: ReactNode }) {
  const { errors, prefix } = useContext(Errors);
  const messages = errors[name];
  const common = { id: `${prefix}-field-${name}`, name, required, maxLength, "aria-invalid": messages ? true : undefined, "aria-describedby": messages ? `${prefix}-error-${name}` : undefined };
  return <div className="admin-field"><label htmlFor={common.id}>{label}</label>{children ? <select {...common} defaultValue={defaultValue ?? ""}>{children}</select> : type === "textarea" ? <textarea {...common} defaultValue={defaultValue ?? ""} /> : <input {...common} type={type} defaultValue={defaultValue ?? ""} min={type === "number" ? 0 : undefined} />}{messages && <span id={`${prefix}-error-${name}`} className="admin-error">{messages.join(" ")}</span>}</div>;
}

export function Checkbox({ name, label, checked }: { name: string; label: string; checked?: boolean }) { return <p><label><input type="checkbox" name={name} defaultChecked={checked} /> {label}</label></p>; }

export type ImageAsset = { id: string; key: string };
export function Images({ initial = [], single = false }: { initial?: ImageAsset[]; single?: boolean }) {
  const [images, setImages] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const field = single ? "assetId" : "assetIds";
  const { errors, prefix } = useContext(Errors);
  const messages = errors[field];
  async function upload(file?: File) {
    if (!file) return;
    setBusy(true); setError("");
    try {
      const body = new FormData(); body.append("file", file);
      const response = await fetch("/api/uploads", { method: "POST", body });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Gagal mengunggah gambar.");
      setImages((previous) => single ? [{ id: data.id, key: data.key }] : [...previous, { id: data.id, key: data.key }]);
    } catch (e) { setError(e instanceof Error ? e.message : "Gagal mengunggah gambar."); }
    finally { setBusy(false); }
  }
  function move(index: number, direction: number) { setImages((previous) => { const next = [...previous]; const target = index + direction; if (target < 0 || target >= next.length) return previous; [next[index], next[target]] = [next[target], next[index]]; return next; }); }
  return <fieldset id={`${prefix}-field-${field}`} aria-describedby={messages ? `${prefix}-error-${field}` : undefined}><legend>{single ? "Gambar" : "Foto produk"}</legend><label htmlFor={`${prefix}-upload-${field}`}>Unggah JPEG, PNG, atau WebP (maks. 8 MiB)</label><input id={`${prefix}-upload-${field}`} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(event) => { void upload(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} />{busy && <p role="status">Mengunggah…</p>}{error && <p role="alert">{error}</p>}{messages && <p id={`${prefix}-error-${field}`} className="admin-error">{messages.join(" ")}</p>}
    <ol className="admin-images">{images.map((image, index) => <li key={`${image.id}-${index}`}><input type="hidden" name={field} value={image.id} /><img src={`/media/${image.key}`} alt={`Gambar ${index + 1}`} width={120} height={120} />{!single && <><button type="button" onClick={() => move(index, -1)} disabled={index === 0} aria-label={`Naikkan gambar ${index + 1}`}>Naik</button><button type="button" onClick={() => move(index, 1)} disabled={index === images.length - 1} aria-label={`Turunkan gambar ${index + 1}`}>Turun</button></>}<button type="button" onClick={() => setImages((previous) => previous.filter((_, i) => i !== index))} aria-label={`Hapus gambar ${index + 1}`}>Hapus</button></li>)}</ol>
  </fieldset>;
}

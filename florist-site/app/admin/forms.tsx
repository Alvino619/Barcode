"use client";

import { createContext, startTransition, useActionState, useContext, useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { flushSync } from "react-dom";
import type { ReactNode } from "react";
import { WorkflowProvider, useRequiredWorkflow, useWorkflow } from "./workflow";

type Result = { ok: boolean; error?: string; fieldErrors?: Record<string, string[]>; warning?: string; id?: string };
type Action = (data: FormData) => Promise<Result>;
type FormProps = { action?: Action; endpoint?: string; draftKind?: "category" | "product" | "store" | "landing"; children?: ReactNode; submit?: string; confirm?: string; redirectBase?: string; redirectTo?: string; resetOnSuccess?: boolean; variant?: "primary" | "secondary" | "danger" };
type ErrorContext = { errors: Record<string, string[]>; prefix: string; changed: () => void; uploading: (busy: boolean) => void; busy: boolean; restoredImages?: ImageAsset[] };
const Errors = createContext<ErrorContext>({ errors: {}, prefix: "", changed: () => {}, uploading: () => {}, busy: false });

export function Form(props: FormProps) {
  const workflow = useWorkflow();
  return workflow ? <FormContent {...props} /> : <WorkflowProvider><FormContent {...props} /></WorkflowProvider>;
}

function FormContent({ action, endpoint, draftKind, children, submit = "Simpan draft", confirm, redirectBase, redirectTo, resetOnSuccess, variant = "primary" }: FormProps) {
  const router = useRouter();
  const workflow = useRequiredWorkflow();
  const prefix = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const storageKey = useRef<string | null>(null);
  const [editorIdentity, setEditorIdentity] = useState("");
  const [restoredImages, setRestoredImages] = useState<ImageAsset[] | undefined>();
  const inFlight = useRef(false);
  const [localError, setLocalError] = useState("");
  const [dirty, setDirty] = useState(false);
  const [cleared, setCleared] = useState<string[]>([]);
  const [state, run, pending] = useActionState(async (_: Result, data: FormData): Promise<Result> => {
    try {
      let result: Result;
      if (draftKind || endpoint) {
        const body = new URLSearchParams();
        for (const [key, value] of data) if (typeof value === "string") body.append(key, value);
        const response = await fetch(endpoint ?? `/api/drafts/${draftKind}`, { method: "POST", body });
        result = await response.json() as Result;
        if (!response.ok && !result.error) result = { ...result, ok: false, error: response.status === 409 ? "Data telah berubah. Muat ulang halaman sebelum menyimpan kembali." : "Tidak dapat memproses permintaan. Silakan coba lagi." };
      } else {
        result = action ? await action(data) : { ok: false, error: "Formulir tidak valid." };
      }
      if (result.ok && draftKind) {
        if (storageKey.current) { try { sessionStorage.removeItem(storageKey.current); } catch {} }
        workflow.update(prefix, { dirty: false });
        setDirty(false);
        setRestoredImages(undefined);
      }
      if (result.ok && redirectTo === "/admin" && !draftKind) {
        try {
          for (let index = sessionStorage.length - 1; index >= 0; index--) {
            const key = sessionStorage.key(index);
            if (key?.startsWith("florist-draft:")) sessionStorage.removeItem(key);
          }
        } catch {}
        try { localStorage.setItem("florist-auth-change", crypto.randomUUID()); } catch {}
      }
      return result;
    } catch {
      return { ok: false, error: "Tidak dapat mengirim formulir. Silakan coba lagi." };
    } finally {
      inFlight.current = false;
      workflow.update(prefix, { saving: false });
    }
  }, { ok: false });
  const resetKey = useRef<string | undefined>(undefined);
  if (resetOnSuccess && state.ok && state.id) resetKey.current = state.id;
  const backup = (form: HTMLFormElement, key: string) => {
    const data = new FormData(form);
    const values = [...data.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string");
    const images = [...form.querySelectorAll<HTMLElement>("[data-asset-id][data-asset-key]")].map((item) => ({ id: item.dataset.assetId!, key: item.dataset.assetKey! }));
    sessionStorage.setItem(key, JSON.stringify({ version: String(data.get("version") ?? ""), values, images }));
  };
  useEffect(() => {
    const form = formRef.current;
    if (!draftKind || !form || !workflow.scope) return;
    const data = new FormData(form);
    const identity = String(data.get("id") ?? "new");
    const version = String(data.get("version") ?? "");
    const key = `florist-draft:${workflow.scope}:${location.pathname}:${draftKind}:${identity}`;
    const previousKey = storageKey.current;
    if (previousKey === key) return;
    const firstStoreSave = draftKind === "store" && previousKey === `florist-draft:${workflow.scope}:${location.pathname}:store:new` && identity === "store";
    if (previousKey && !firstStoreSave) {
      storageKey.current = null;
      setDirty(false);
      setRestoredImages(undefined);
      setCleared([]);
      workflow.update(prefix, { dirty: false });
      setEditorIdentity(key);
      return;
    }
    storageKey.current = key;
    const discard = () => { try { sessionStorage.removeItem(key); sessionStorage.removeItem(`${key}:upload`); } catch {} };
    workflow.update(prefix, { discard });
    if (firstStoreSave && dirty) {
      try {
        backup(form, key);
        sessionStorage.removeItem(previousKey);
      } catch {
        workflow.notify("Perubahan tidak dapat dicadangkan di sesi ini. Simpan draft sebelum meninggalkan halaman.");
      }
      return;
    }
    try {
      const interrupted = sessionStorage.getItem(`${key}:upload`);
      if (interrupted) {
        sessionStorage.removeItem(`${key}:upload`);
        workflow.notify("Unggahan sebelumnya mungkin terputus. Periksa gambar dan unggah kembali jika belum muncul; server mungkin masih memprosesnya.");
      }
      const stored = sessionStorage.getItem(key);
      if (!stored) return;
      const snapshot = JSON.parse(stored) as { version: string; values: [string, string][]; images: ImageAsset[] };
      if (snapshot.version !== version) {
        workflow.notify("Ada perubahan tersimpan di sesi ini, tetapi versi draft sudah berubah. Perubahan tersebut tidak diterapkan.");
        return;
      }
      if (!Array.isArray(snapshot.values) || !Array.isArray(snapshot.images)) return;
      for (const control of form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input[name], textarea[name], select[name]")) {
        if (control instanceof HTMLInputElement && (control.type === "hidden" || control.type === "file")) continue;
        const values = snapshot.values.filter(([name]) => name === control.name).map(([, value]) => value);
        if (control instanceof HTMLInputElement && (control.type === "checkbox" || control.type === "radio")) control.checked = values.includes(control.value);
        else control.value = values[0] ?? "";
      }
      setRestoredImages(snapshot.images);
      workflow.update(prefix, { dirty: true });
      setDirty(true);
      if (!interrupted) workflow.notify("Perubahan draft dari sesi ini telah dipulihkan. Periksa dan simpan kembali.");
    } catch {
      workflow.notify("Perubahan sesi tidak dapat dipulihkan. Periksa isian sebelum melanjutkan.");
    }
  }, [children, draftKind, editorIdentity, prefix, workflow]);
  useEffect(() => () => { workflow.remove(prefix); }, [prefix, workflow]);
  useEffect(() => {
    if (state.ok) {
      if (state.warning) workflow.notify(state.warning);
      if (redirectTo) router.push(redirectTo);
      else if (redirectBase && state.id) router.push(`${redirectBase}/${state.id}`);
      else router.refresh();
    } else if (state.error || state.fieldErrors) {
      summaryRef.current?.focus();
    }
  }, [state, router, redirectBase, redirectTo, workflow]);
  const errors = Object.fromEntries(Object.entries(state.fieldErrors ?? {}).filter(([name]) => !cleared.includes(name)));
  const changed = () => {
    if (!draftKind) return;
    setDirty(true);
    workflow.update(prefix, { dirty: true });
    const form = formRef.current;
    if (!form || !storageKey.current) return;
    try {
      backup(form, storageKey.current);
    } catch {
      workflow.notify("Perubahan tidak dapat dicadangkan di sesi ini. Simpan draft sebelum meninggalkan halaman.");
    }
  };
  const uploading = (busy: boolean) => {
    if (!draftKind) return;
    workflow.update(prefix, { uploading: busy });
    if (storageKey.current) {
      try {
        if (busy) sessionStorage.setItem(`${storageKey.current}:upload`, "1");
        else sessionStorage.removeItem(`${storageKey.current}:upload`);
      } catch { workflow.notify("Status unggahan tidak dapat dicadangkan. Periksa gambar jika halaman ditinggalkan."); }
    }
  };
  async function submitForm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    const blocked = workflow.blocked(!draftKind);
    if (blocked) { setLocalError(blocked); return; }
    if (confirm && !await workflow.confirm(confirm, submit)) return;
    if (inFlight.current) return;
    // The dialog may have remained open while another editor started an upload.
    const blockedAfterConfirm = workflow.blocked(!draftKind);
    if (blockedAfterConfirm) { setLocalError(blockedAfterConfirm); return; }
    const form = formRef.current;
    if (!form) return;
    const data = new FormData(form);
    inFlight.current = true;
    workflow.update(prefix, { saving: true });
    setLocalError(""); setCleared([]);
    startTransition(() => run(data));
  }
  return <form ref={formRef} data-workflow-managed method="post" action={endpoint ?? (draftKind ? `/api/drafts/${draftKind}` : undefined)} onSubmit={submitForm} onChange={(event) => {
    changed();
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement) setCleared((names) => names.includes(target.name) ? names : [...names, target.name]);
  }}>
    <Errors.Provider key={`${editorIdentity}:${resetKey.current ?? ""}`} value={{ errors, prefix, changed, uploading, busy: pending, restoredImages }}>
      <div inert={pending}>{children}</div>
    </Errors.Provider>
    <div role="status" aria-live="polite">{dirty ? "Ada perubahan yang belum disimpan." : state.ok && (state.warning || (draftKind ? "Draft berhasil disimpan." : "Berhasil diproses."))}</div>
    {(localError || state.error || Object.keys(errors).length > 0) && <div ref={summaryRef} tabIndex={-1} role="alert" className="admin-error"><p>{localError || state.error || "Periksa kembali isian berikut:"}</p>{Object.keys(errors).length > 0 && <ul>{Object.entries(errors).flatMap(([field, messages]) => messages.map((message, index) => {
      const control = formRef.current?.elements.namedItem(field);
      const label = control instanceof HTMLElement ? formRef.current?.querySelector(`label[for="${CSS.escape(control.id)}"]`)?.textContent : undefined;
      return <li key={`${field}-${index}`}><a href={`#${prefix}-field-${field}`}>{label || (field === "assetId" ? "Gambar" : field === "assetIds" ? "Foto produk" : "Isian")}: {message}</a></li>;
    }))}</ul>}</div>}
    <button className={`button button-${variant}`} disabled={pending} type="submit">{pending ? "Memproses…" : submit}</button>
  </form>;
}

export function Field({ name, label, defaultValue, type = "text", required, maxLength, children }: { name: string; label: string; defaultValue?: string | number | null; type?: string; required?: boolean; maxLength?: number; children?: ReactNode }) {
  const { errors, prefix } = useContext(Errors);
  const messages = errors[name];
  const common = { id: `${prefix}-field-${name}`, name, required, maxLength, "aria-invalid": messages ? true : false, "aria-describedby": messages ? `${prefix}-error-${name}` : undefined };
  return <div className="admin-field"><label htmlFor={common.id}>{label}{required && <span> (wajib)</span>}</label>{children ? <select {...common} defaultValue={defaultValue ?? ""}>{children}</select> : type === "textarea" ? <textarea {...common} defaultValue={defaultValue ?? ""} /> : <input {...common} type={type} defaultValue={defaultValue ?? ""} min={type === "number" ? 0 : undefined} autoComplete={type === "password" ? "current-password" : type === "email" ? "email" : undefined} />}{messages && <span id={`${prefix}-error-${name}`} className="admin-error">{messages.join(" ")}</span>}</div>;
}

export function Checkbox({ name, label, checked }: { name: string; label: string; checked?: boolean }) {
  const { errors, prefix } = useContext(Errors);
  const messages = errors[name];
  return <div className="admin-field"><label htmlFor={`${prefix}-field-${name}`}><input id={`${prefix}-field-${name}`} type="checkbox" name={name} defaultChecked={checked} aria-invalid={!!messages} aria-describedby={messages ? `${prefix}-error-${name}` : undefined} /> {label}</label>{messages && <span id={`${prefix}-error-${name}`} className="admin-error">{messages.join(" ")}</span>}</div>;
}

export type ImageAsset = { id: string; key: string };
export function Images({ initial = [], single = false }: { initial?: ImageAsset[]; single?: boolean }) {
  const [images, setImages] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const field = single ? "assetId" : "assetIds";
  const { errors, prefix, changed, uploading, busy: saving, restoredImages } = useContext(Errors);
  const messages = errors[field];
  useEffect(() => { if (restoredImages) setImages(restoredImages); }, [restoredImages]);
  async function upload(file?: File) {
    if (!file || busyRef.current || saving) return;
    busyRef.current = true; uploading(true); setBusy(true); setError("");
    try {
      const body = new FormData(); body.append("file", file);
      const response = await fetch("/api/uploads", { method: "POST", body });
      const data = await response.json();
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : "Gagal mengunggah gambar.");
      if (!mounted.current) return;
      flushSync(() => setImages((previous) => single ? [{ id: data.id, key: data.key }] : [...previous, { id: data.id, key: data.key }]));
      changed();
    } catch (e) { if (mounted.current) setError(e instanceof Error ? e.message : "Gagal mengunggah gambar."); }
    finally { busyRef.current = false; if (mounted.current) { uploading(false); setBusy(false); } }
  }
  function move(index: number, direction: number) {
    const target = index + direction;
    if (target < 0 || target >= images.length) return;
    flushSync(() => setImages((previous) => { const next = [...previous]; [next[index], next[target]] = [next[target], next[index]]; return next; }));
    changed();
  }
  return <fieldset id={`${prefix}-field-${field}`} aria-describedby={messages ? `${prefix}-error-${field}` : undefined}><legend>{single ? "Gambar" : "Foto produk"}</legend><label htmlFor={`${prefix}-upload-${field}`}>Unggah JPEG, PNG, atau WebP (maks. 8 MiB)</label><input id={`${prefix}-upload-${field}`} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy || saving} aria-invalid={!!messages} aria-describedby={messages ? `${prefix}-error-${field}` : undefined} onChange={(event) => { void upload(event.currentTarget.files?.[0]); event.currentTarget.value = ""; }} /><p role="status" aria-live="polite">{busy ? "Mengunggah gambar…" : ""}</p>{error && <p role="alert" className="admin-error">{error}</p>}{messages && <p id={`${prefix}-error-${field}`} className="admin-error">{messages.join(" ")}</p>}
    <ol className="admin-images">{images.map((image, index) => <li key={`${image.id}-${index}`} data-asset-id={image.id} data-asset-key={image.key}><input type="hidden" name={field} value={image.id} /><img src={`/media/${image.key}`} alt={`Gambar ${index + 1}`} width={120} height={120} />{!single && <><button className="button button-secondary" type="button" onClick={() => move(index, -1)} disabled={busy || index === 0} aria-label={`Naikkan gambar ${index + 1}`}>Naik</button><button className="button button-secondary" type="button" onClick={() => move(index, 1)} disabled={busy || index === images.length - 1} aria-label={`Turunkan gambar ${index + 1}`}>Turun</button></>}<button className="button button-secondary" type="button" disabled={busy} onClick={() => { flushSync(() => setImages((previous) => previous.filter((_, i) => i !== index))); changed(); }} aria-label={`Hapus gambar ${index + 1}`}>Hapus</button></li>)}</ol>
  </fieldset>;
}

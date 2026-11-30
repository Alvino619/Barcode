"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

type Editor = { dirty: boolean; uploading: boolean; saving: boolean; discard?: () => void };
type Workflow = {
  scope?: string;
  update: (id: string, patch: Partial<Editor>) => void;
  remove: (id: string) => void;
  blocked: (mutation: boolean) => string | undefined;
  confirm: (message: string, action?: string) => Promise<boolean>;
  notify: (message: string) => void;
};

const WorkflowContext = createContext<Workflow | null>(null);
export function useWorkflow() { return useContext(WorkflowContext); }

export function useRequiredWorkflow() {
  const value = useWorkflow();
  if (!value) throw new Error("WorkflowProvider diperlukan untuk formulir admin.");
  return value;
}
const reloadPage = () => location.reload();


export function WorkflowProvider({ children, scope, reload = reloadPage }: { children: ReactNode; scope?: string; reload?: () => void }) {
  const editors = useRef(new Map<string, Editor>());
  const [, render] = useState(0);
  const [notice, setNotice] = useState("");
  const [question, setQuestion] = useState<{ message: string; action: string } | null>(null);
  const [sessionError, setSessionError] = useState(false);
  const retrySession = useRef<(() => void) | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const answer = useRef<((value: boolean) => void) | null>(null);
  const bypass = useRef(false);
  const titleId = useId();
  const messageId = useId();

  const update = useCallback((id: string, patch: Partial<Editor>) => {
    const current = editors.current.get(id) ?? { dirty: false, uploading: false, saving: false };
    editors.current.set(id, { ...current, ...patch });
    render((n) => n + 1);
  }, []);
  const remove = useCallback((id: string) => { editors.current.delete(id); render((n) => n + 1); }, []);
  const blocked = useCallback((mutation: boolean) => {
    const states = [...editors.current.values()];
    if (states.some((state) => state.uploading)) return "Tunggu hingga unggahan gambar selesai.";
    if (states.some((state) => state.saving)) return "Tunggu hingga penyimpanan selesai.";
    if (mutation && states.some((state) => state.dirty)) return "Ada perubahan yang belum disimpan di formulir ini atau formulir lain. Simpan semua draft terlebih dahulu.";
    return undefined;
  }, []);
  const confirm = useCallback((message: string, action = "Lanjutkan") => {
    if (answer.current) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      answer.current = resolve;
      setQuestion({ message, action });
    });
  }, []);
  const notify = useCallback((message: string) => setNotice(message), []);
  const value = useMemo(() => ({ scope, update, remove, blocked, confirm, notify }), [scope, update, remove, blocked, confirm, notify]);
  useEffect(() => {
    if (!scope) return;
    try {
      const prefix = `florist-draft:${scope}:`;
      for (let index = sessionStorage.length - 1; index >= 0; index--) {
        const key = sessionStorage.key(index);
        if (key?.startsWith("florist-draft:") && !key.startsWith(prefix)) sessionStorage.removeItem(key);
      }
    } catch {}
  }, [scope]);

  useEffect(() => {
    if (question && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [question]);
  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if ([...editors.current.values()].some((state) => state.dirty || state.uploading || state.saving)) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    const click = (event: MouseEvent) => {
      if (bypass.current || event.defaultPrevented || event.button !== 0) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]");
      if (!(link instanceof HTMLAnchorElement) || link.hasAttribute("download")) return;
      const url = new URL(link.href, location.href);
      if (url.origin === location.origin && url.pathname === location.pathname && url.search === location.search && url.hash) return;
      const states = [...editors.current.values()];
      if (!states.some((state) => state.dirty || state.uploading || state.saving)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const opensNewTab = link.target === "_blank" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
      if (opensNewTab) { notify("Simpan perubahan draft sebelum membuka halaman lain."); return; }
      const busy = blocked(false);
      if (busy) { notify(busy); return; }
      void confirm("Ada perubahan yang belum disimpan. Tinggalkan halaman dan buang perubahan tersebut?", "Tinggalkan halaman").then((accepted) => {
        if (!accepted || !link.isConnected) return;
        for (const state of editors.current.values()) { state.discard?.(); state.dirty = false; }
        bypass.current = true;
        link.click();
        bypass.current = false;
      });
    };
    const announceLogout = (form: HTMLFormElement) => {
      if (!form.hasAttribute("data-workflow-logout")) return;
      try {
        for (let index = sessionStorage.length - 1; index >= 0; index--) {
          const key = sessionStorage.key(index);
          if (key?.startsWith("florist-draft:")) sessionStorage.removeItem(key);
        }
      } catch {}
      try { localStorage.setItem("florist-auth-change", crypto.randomUUID()); } catch {}
    };
    const submit = (event: SubmitEvent) => {
      const form = event.target;
      if (event.defaultPrevented || !(form instanceof HTMLFormElement) || form.hasAttribute("data-workflow-managed") || form.method === "dialog") return;
      if (bypass.current) { announceLogout(form); return; }
      const states = [...editors.current.values()];
      if (!states.some((state) => state.dirty || state.uploading || state.saving)) { announceLogout(form); return; }
      event.preventDefault();
      event.stopImmediatePropagation();
      const busy = blocked(false);
      if (busy) { notify(busy); return; }
      const submitter = event.submitter;
      void confirm("Ada perubahan yang belum disimpan. Tinggalkan halaman dan buang perubahan tersebut?", "Tinggalkan halaman").then((accepted) => {
        if (!accepted || !form.isConnected) return;
        for (const state of editors.current.values()) { state.discard?.(); state.dirty = false; }
        bypass.current = true;
        form.requestSubmit(submitter instanceof HTMLButtonElement || submitter instanceof HTMLInputElement ? submitter : undefined);
        bypass.current = false;
      });
    };
    const clearDrafts = () => {
      try {
        for (let index = sessionStorage.length - 1; index >= 0; index--) {
          const key = sessionStorage.key(index);
          if (key?.startsWith("florist-draft:")) sessionStorage.removeItem(key);
        }
      } catch {}
    };
    let generation = 0;
    const authChange = (event: StorageEvent) => {
      if (event.key !== "florist-auth-change") return;
      generation++;
      clearDrafts();
      document.documentElement.style.visibility = "hidden";
      reload();
    };
    // A cached admin document must never be displayed after its cookie changes.
    const pageHide = () => { if (scope) document.documentElement.style.visibility = "hidden"; };
    const pageShow = (event: PageTransitionEvent) => {
      if (scope && event.persisted) reload();
    };
    let hidden = false;
    const isHidden = () => document.visibilityState === "hidden";
    const verifySession = async () => {
      if (!scope) return;
      const current = ++generation;
      setSessionError(false);
      try {
        const response = await fetch("/api/admin/session", { cache: "no-store" });
        if (current !== generation || isHidden()) return;
        if (response.status === 401) {
          clearDrafts();
          reload();
          return;
        }
        if (!response.ok) throw new Error("session check failed");
        const data: unknown = await response.json();
        if (current !== generation || isHidden()) return;
        if (!data || typeof data !== "object" || !("scope" in data) || data.scope !== scope) {
          clearDrafts();
          reload();
          return;
        }
        document.documentElement.style.visibility = "";
      } catch {
        if (current === generation && !isHidden()) setSessionError(true);
      }
    };
    retrySession.current = () => { void verifySession(); };
    const visibility = () => {
      if (!scope) return;
      if (document.visibilityState === "hidden") {
        hidden = true;
        generation++;
        // A hidden modal remains in the top layer and would block the retry UI.
        for (const openDialog of document.querySelectorAll<HTMLDialogElement>("dialog[open]")) openDialog.close();
        document.documentElement.style.visibility = "hidden";
      } else if (hidden) {
        hidden = false;
        void verifySession();
      }
    };
    window.addEventListener("storage", authChange);
    window.addEventListener("pagehide", pageHide);
    window.addEventListener("pageshow", pageShow);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", click, true);
    document.addEventListener("submit", submit, true);
    return () => {
      generation++;
      retrySession.current = null;
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", click, true);
      document.removeEventListener("submit", submit, true);
      window.removeEventListener("storage", authChange);
      window.removeEventListener("pagehide", pageHide);
      window.removeEventListener("pageshow", pageShow);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [blocked, confirm, notify, reload, scope]);
  useEffect(() => () => { answer.current?.(false); answer.current = null; }, []);

  return <WorkflowContext.Provider value={value}>
    {children}
    {sessionError && <div role="alert" style={{ visibility: "visible", position: "fixed", inset: 0, zIndex: 2147483647, background: "white", color: "black", padding: "2rem" }}>
      <p>Sesi tidak dapat diperiksa. Periksa koneksi lalu coba lagi; perubahan di halaman ini belum dibuang.</p>
      <button type="button" onClick={() => retrySession.current?.()}>Periksa lagi</button>
    </div>}
    <div className="workflow-toast" role="status" aria-live="polite">{notice && <><span>{notice}</span> <button type="button" onClick={() => setNotice("")} aria-label="Tutup pemberitahuan">×</button></>}</div>
    <dialog ref={dialog} className="workflow-dialog" aria-labelledby={titleId} aria-describedby={messageId} onClose={(event) => {
      const accepted = event.currentTarget.returnValue === "confirm";
      event.currentTarget.returnValue = "";
      const resolve = answer.current; answer.current = null; setQuestion(null); resolve?.(accepted);
    }}>
      <h1 id={titleId}>Konfirmasi</h1>
      <p id={messageId}>{question?.message}</p>
      <form method="dialog" className="admin-actions">
        <button className="button button-secondary" value="cancel" autoFocus>Batal</button>
        <button className="button button-danger" value="confirm">{question?.action}</button>
      </form>
    </dialog>
  </WorkflowContext.Provider>;
}

// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Field, Form, Images } from "../app/admin/forms";
import { WorkflowProvider } from "../app/admin/workflow";

const router = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));

const key = (scope: string) => `florist-draft:${scope}:/admin/products/new:product:new`;
let host: HTMLDivElement;
let root: Root;
const reload = vi.fn();

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => { resolve = settle; });
  return { promise, resolve };
}

async function render(scope = "session-a", withImages = false) {
  await act(async () => {
    root.render(<WorkflowProvider scope={scope} reload={reload}>
      <a href="/admin">Kembali</a>
      <form data-workflow-logout onSubmit={(event) => event.preventDefault()}><button>Keluar</button></form>
      <Form draftKind="product"><Field name="name" label="Nama" defaultValue="Asli" />{withImages && <Images />}</Form>
    </WorkflowProvider>);
  });
}

beforeEach(() => {
  reload.mockClear();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  history.replaceState(null, "", "/admin/products/new");
  sessionStorage.clear(); localStorage.clear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove(); document.documentElement.style.visibility = "";
  Reflect.deleteProperty(document, "visibilityState");
  vi.unstubAllGlobals();
});

async function changeName(value: string) {
  const input = host.querySelector<HTMLInputElement>('input[name="name"]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("admin draft workflow", () => {
  it("backs up dirty values, warns before navigation, and restores them only for the same session", async () => {
    await render();
    await changeName("Belum disimpan");
    expect(sessionStorage.getItem(key("session-a"))).toContain("Belum disimpan");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    await act(async () => { host.querySelector("a")!.dispatchEvent(click); });
    expect(click.defaultPrevented).toBe(true);
    expect(host.querySelector("dialog")!.open).toBe(true);
    await act(async () => root.unmount());
    root = createRoot(host);
    await render("session-a");
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Belum disimpan");
    await act(async () => root.unmount());
    root = createRoot(host);
    await render("session-b");
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Asli");
    expect(sessionStorage.getItem(key("session-a"))).toBeNull();
  });

  it("recovers edits after the first store save refreshes its identity", async () => {
    history.replaceState(null, "", "/admin/store");
    router.refresh.mockClear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, id: "store" }), { status: 200 })));
    const renderStore = async (saved: boolean) => {
      await act(async () => {
        root.render(<WorkflowProvider scope="session-a" reload={reload}>
          <Form draftKind="store">
            {saved && <><input type="hidden" name="id" value="store" /><input type="hidden" name="version" value="1" /></>}
            <Field name="name" label="Nama" defaultValue={saved ? "Tersimpan" : ""} />
          </Form>
        </WorkflowProvider>);
      });
    };
    await renderStore(false);
    await changeName("Tersimpan");
    await act(async () => { host.querySelector<HTMLFormElement>("[data-workflow-managed]")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(router.refresh).toHaveBeenCalledOnce();
    await changeName("Edit sebelum refresh");
    await renderStore(true);
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Edit sebelum refresh");
    const storeKey = "florist-draft:session-a:/admin/store:store:store";
    expect(sessionStorage.getItem(storeKey)).toContain("Edit sebelum refresh");
    await changeName("Edit setelah refresh");
    expect(sessionStorage.getItem(storeKey)).toContain("Edit setelah refresh");
    await act(async () => root.unmount());
    root = createRoot(host);
    await renderStore(true);
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Edit setelah refresh");
  });

  it("does not carry an editor or recovered images into another record", async () => {
    const renderRecord = async (id: string, name: string) => {
      await act(async () => {
        root.render(<WorkflowProvider scope="session-a" reload={reload}>
          <Form draftKind="product">
            <input type="hidden" name="id" value={id} /><input type="hidden" name="version" value="1" />
            <Field name="name" label="Nama" defaultValue={name} /><Images initial={[{ id, key: id }]} />
          </Form>
        </WorkflowProvider>);
      });
    };
    await renderRecord("a", "Produk A");
    await changeName("Edit A");
    await renderRecord("b", "Produk B");
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Produk B");
    expect(host.querySelector('[data-asset-id="a"]')).toBeNull();
    expect(host.querySelector('[data-asset-id="b"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Ada perubahan yang belum disimpan.");
    await renderRecord("a", "Produk A");
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Edit A");
    expect(host.querySelector('[data-asset-id="a"]')).not.toBeNull();
  });

  it("blocks navigation and submission during upload and recovers without attaching an interrupted response", async () => {
    const { promise, resolve: finish } = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn(() => promise));
    await render("session-a", true);
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "image.png", { type: "image/png" })] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(sessionStorage.getItem(`${key("session-a")}:upload`)).toBe("1");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    await act(async () => { host.querySelector("a")!.dispatchEvent(click); });
    expect(click.defaultPrevented).toBe(true);
    expect(host.textContent).toContain("Tunggu hingga unggahan gambar selesai");
    await act(async () => { host.querySelector<HTMLFormElement>('[data-workflow-managed]')!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
    root = createRoot(host);
    await render("session-a", true);
    expect(host.textContent).toContain("Unggahan sebelumnya mungkin terputus");
    await act(async () => { finish(new Response(JSON.stringify({ id: "old", key: "old" }), { status: 201 })); });
    expect(host.querySelector('[data-asset-id="old"]')).toBeNull();
  });
  it("keeps an active upload and dirty editor intact when the same session returns to the tab", async () => {
    const upload = deferred<Response>();
    const session = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn((url: string) => url === "/api/uploads" ? upload.promise : session.promise));
    await render("session-a", true);
    await changeName("Sedang diedit");
    const input = host.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { configurable: true, value: [new File(["x"], "image.png", { type: "image/png" })] });
    await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(document.documentElement.style.visibility).toBe("hidden");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(vi.mocked(fetch)).toHaveBeenCalledWith("/api/admin/session", { cache: "no-store" });
    expect(document.documentElement.style.visibility).toBe("hidden");
    await act(async () => { session.resolve(new Response(JSON.stringify({ scope: "session-a" }), { status: 200 })); });
    expect(document.documentElement.style.visibility).toBe("");
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Sedang diedit");
    expect(host.textContent).toContain("Mengunggah gambar");
    await act(async () => { upload.resolve(new Response(JSON.stringify({ id: "photo", key: "photo" }), { status: 201 })); });
    expect(reload).not.toHaveBeenCalled();
    expect(host.querySelector('[data-asset-id="photo"]')).not.toBeNull();
  });

  it("keeps the editor hidden and offers a retry if session verification fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await render();
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(document.documentElement.style.visibility).toBe("hidden");
    expect(host.textContent).toContain("Sesi tidak dapat diperiksa");
    expect(host.textContent).toContain("Periksa lagi");
  });

  it("discards snapshots instead of revealing an editor after the session changes", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ scope: "session-b" }), { status: 200 })));
    await render();
    sessionStorage.setItem(key("session-a"), "private");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(sessionStorage.getItem(key("session-a"))).toBeNull();
    expect(document.documentElement.style.visibility).toBe("hidden");
    expect(reload).toHaveBeenCalledOnce();
  });


  it("clears draft snapshots and broadcasts logout after the form is submitted", async () => {
    await render();
    sessionStorage.setItem(key("session-a"), "private");
    const form = host.querySelector<HTMLFormElement>("[data-workflow-logout]")!;
    await act(async () => { form.dispatchEvent(new SubmitEvent("submit", { bubbles: true, cancelable: true })); });
    expect(sessionStorage.getItem(key("session-a"))).toBeNull();
    expect(localStorage.getItem("florist-auth-change")).toBeTruthy();
  });

  it("purges legacy snapshots and clears this tab on an authentication change in another tab", async () => {
    sessionStorage.setItem("florist-draft:/admin/products/new:product:new", "legacy private data");
    await render();
    expect(sessionStorage.getItem("florist-draft:/admin/products/new:product:new")).toBeNull();
    sessionStorage.setItem(key("session-a"), "private");
    await act(async () => { window.dispatchEvent(new StorageEvent("storage", { key: "florist-auth-change", newValue: "other-tab" })); });
    expect(sessionStorage.getItem(key("session-a"))).toBeNull();
    expect(document.documentElement.style.visibility).toBe("hidden");
    expect(reload).toHaveBeenCalledOnce();
  });

  it("hides the admin document when it enters the history cache", async () => {
    await render();
    await act(async () => { window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })); });
    expect(document.documentElement.style.visibility).toBe("hidden");
  });

  it("blocks other mutations and navigation while a publication is pending", async () => {
    const publication = deferred<Response>();
    vi.stubGlobal("fetch", vi.fn(() => publication.promise));
    await act(async () => {
      root.render(<WorkflowProvider scope="session-a" reload={reload}>
        <a href="/admin">Kembali</a>
        <Form endpoint="/api/publication/product/publish/1" submit="Publikasikan" />
        <Form endpoint="/api/publication/product/delete/1" submit="Hapus" />
      </WorkflowProvider>);
    });
    const forms = host.querySelectorAll<HTMLFormElement>("[data-workflow-managed]");
    await act(async () => { forms[0].dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await act(async () => { forms[1].dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(vi.mocked(fetch)).toHaveBeenCalledTimes(1);
    expect(host.textContent).toContain("Tunggu hingga penyimpanan selesai");
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    await act(async () => { host.querySelector("a")!.dispatchEvent(click); });
    expect(click.defaultPrevented).toBe(true);
    await act(async () => { publication.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 })); });
  });

  it("redirects after a successful delete even if storefront revalidation warns", async () => {
    router.push.mockClear();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true, warning: "Penyegaran tertunda" }), { status: 200 })));
    await act(async () => {
      root.render(<WorkflowProvider scope="session-a" reload={reload}>
        <Form endpoint="/api/publication/product/delete/1" redirectTo="/admin/products" />
      </WorkflowProvider>);
    });
    await act(async () => { host.querySelector<HTMLFormElement>("[data-workflow-managed]")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(router.push).toHaveBeenCalledWith("/admin/products");
    expect(host.textContent).toContain("Penyegaran tertunda");
  });

  it("refuses a recovered snapshot from an older draft version", async () => {
    sessionStorage.setItem(key("session-a"), JSON.stringify({ version: "old", values: [["name", "Lama"]], images: [] }));
    await render();
    expect(host.querySelector<HTMLInputElement>('input[name="name"]')!.value).toBe("Asli");
    expect(host.textContent).toContain("versi draft sudah berubah");
  });
});

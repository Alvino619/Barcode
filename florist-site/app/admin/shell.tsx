"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

const links = [
  { href: "/admin", label: "Ringkasan", icon: "⌂" },
  { href: "/admin/products", label: "Produk", icon: "◇" },
  { href: "/admin/categories", label: "Kategori", icon: "▦" },
  { href: "/admin/store", label: "Profil toko", icon: "◎" },
  { href: "/admin/media", label: "Banner & galeri", icon: "▧" },
  { href: "/admin/preview", label: "Pratinjau", icon: "↗" },
];

export function AdminShell({ children, logout }: { children: ReactNode; logout: ReactNode }) {
  const pathname = usePathname();
  const dialog = useRef<HTMLDialogElement>(null);
  const active = links.findLast((link) => pathname === link.href || (link.href !== "/admin" && pathname.startsWith(`${link.href}/`))) ?? links[0];
  const [open, setOpen] = useState(false);

  useEffect(() => { dialog.current?.close(); }, [pathname]);

  function navigation() {
    return <nav className="admin-nav" aria-label="Navigasi admin">
      <span className="admin-nav-label">MENU UTAMA</span>
      {links.map((link) => <Link key={link.href} href={link.href} className={active.href === link.href ? "admin-nav-link is-active" : "admin-nav-link"} aria-current={active.href === link.href ? "page" : undefined}><span aria-hidden="true" className="admin-nav-icon">{link.icon}</span>{link.label}</Link>)}
    </nav>;
  }
  function sidebar() {
    return <><Link href="/admin" className="admin-brand"><span className="admin-brand-mark" aria-hidden="true">✿</span><span><strong>Florist</strong><small>RUANG PENGELOLAAN</small></span></Link>{navigation()}<div className="admin-sidebar-footer">{logout}</div></>;
  }
  return <div className="admin-shell">
    <a className="admin-skip" href="#admin-content">Lewati ke konten</a>
    <aside className="admin-sidebar">{sidebar()}</aside>
    <dialog id="admin-drawer" ref={dialog} className="admin-drawer" aria-labelledby="admin-drawer-title" onClose={() => setOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="admin-drawer-heading"><span id="admin-drawer-title">Navigasi</span><button type="button" className="admin-icon-button" autoFocus onClick={() => dialog.current?.close()} aria-label="Tutup navigasi">×</button></div>
      {sidebar()}
    </dialog>
    <div className="admin-workspace">
      <header className="admin-topbar">
        <button type="button" className="admin-menu-button" onClick={() => { dialog.current?.showModal(); setOpen(true); }} aria-label="Buka navigasi" aria-controls="admin-drawer" aria-expanded={open}>☰</button>
        <nav className="admin-breadcrumb" aria-label="Jejak halaman"><Link href="/admin">Admin</Link><span aria-hidden="true">/</span><span aria-current="page">{active.label}</span></nav>
        <Link href="/" className="admin-view-store" target="_blank" rel="noreferrer">Lihat toko <span aria-hidden="true">↗</span><span className="admin-visually-hidden"> (buka tab baru)</span></Link>
      </header>
      {pathname === "/admin/preview" ? <div id="admin-content" tabIndex={-1} className="admin-main">{children}</div> : <main id="admin-content" tabIndex={-1} className="admin-main">{children}</main>}
    </div>
  </div>;
}

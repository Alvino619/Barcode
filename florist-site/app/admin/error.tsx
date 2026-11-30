"use client";

export default function AdminError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <div className="admin-page"><section className="panel"><div className="panel-body"><h1>Halaman tidak dapat dimuat</h1><p>Terjadi kesalahan. Silakan coba lagi.</p><button type="button" className="button button-primary" onClick={reset}>Coba lagi</button></div></section></div>;
}

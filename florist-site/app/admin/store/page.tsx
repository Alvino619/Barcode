import Link from "next/link";
import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { publishStore, unpublishStore } from "../actions";
import { Field, Form } from "../forms";
import { Controls, Status } from "../controls";

export default async function StorePage() {
  await requireAdmin();
  const store = await db.store.findUnique({ where: { id: "store" }, include: { draftRevision: true } });
  const draft = store?.draftRevision;

  return <div className="admin-page">
    <header className="page-header">
      <div>
        <h1>Profil toko</h1>
        <p className="page-intro">Kelola informasi dan kontak yang ditampilkan di situs toko.</p>
      </div>
      {store && <Status entity={store} />}
    </header>

    <section className="panel" aria-labelledby="store-details">
      <div className="panel-header">
        <h2 id="store-details">Informasi toko</h2>
        <p>Simpan perubahan sebagai draft, lalu pratinjau sebelum mempublikasikannya.</p>
      </div>
      <div className="panel-body">
        <Form draftKind="store">
          {store && <><input type="hidden" name="id" value="store" /><input type="hidden" name="version" value={store.draftVersion} /></>}
          <div className="form-grid">
            <Field name="name" label="Nama toko" defaultValue={draft?.name} required />
            <Field name="description" label="Deskripsi" type="textarea" defaultValue={draft?.description} />
            <Field name="address" label="Alamat" type="textarea" defaultValue={draft?.address} />
            <Field name="openingHours" label="Jam operasional" defaultValue={draft?.openingHours} />
          </div>
          <h3>Kontak dan media sosial</h3>
          <p className="field-hint">Gunakan nomor WhatsApp dengan kode negara dan tautan media sosial HTTPS. Kosongkan kontak yang tidak digunakan.</p>
          <div className="form-grid">
            <Field name="whatsapp" label="Nomor WhatsApp internasional" type="tel" defaultValue={draft?.whatsapp} />
            <Field name="instagramUrl" label="URL Instagram" type="url" defaultValue={draft?.instagramUrl} />
            <Field name="facebookUrl" label="URL Facebook" type="url" defaultValue={draft?.facebookUrl} />
            <Field name="tiktokUrl" label="URL TikTok" type="url" defaultValue={draft?.tiktokUrl} />
          </div>
        </Form>
      </div>
    </section>

    <section className="panel" aria-labelledby="store-publishing">
      <div className="panel-header">
        <h2 id="store-publishing">Publikasi</h2>
        <p>Hanya draft yang sudah disimpan dapat dipratinjau atau dipublikasikan.</p>
      </div>
      <div className="panel-body">
        <Link className="button button-secondary" href="/admin/preview">Pratinjau draft tersimpan</Link>
        {store && <Controls published={!!store.publishedRevisionId} publish={publishStore} unpublish={unpublishStore} />}
      </div>
    </section>
  </div>;
}

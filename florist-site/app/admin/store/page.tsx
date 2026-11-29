import { db } from "@/server/db";
import { requireAdmin } from "@/server/auth";
import { publishStore, unpublishStore } from "../actions";
import { Field, Form } from "../forms";
import { Controls, Status } from "../controls";

export default async function StorePage() {
  await requireAdmin();
  const store = await db.store.findUnique({ where: { id: "store" }, include: { draftRevision: true } }); const draft = store?.draftRevision;
  return <><h1>Profil toko</h1>{store && <p><Status entity={store} /></p>}<Form draftKind="store">{store && <><input type="hidden" name="id" value="store" /><input type="hidden" name="version" value={store.draftVersion} /></>}
    <Field name="name" label="Nama toko" defaultValue={draft?.name} required /><Field name="description" label="Deskripsi" type="textarea" defaultValue={draft?.description} /><Field name="address" label="Alamat" type="textarea" defaultValue={draft?.address} /><Field name="openingHours" label="Jam operasional" defaultValue={draft?.openingHours} /><Field name="whatsapp" label="Nomor WhatsApp internasional" type="tel" defaultValue={draft?.whatsapp} /><Field name="instagramUrl" label="URL Instagram (HTTPS)" type="url" defaultValue={draft?.instagramUrl} /><Field name="facebookUrl" label="URL Facebook (HTTPS)" type="url" defaultValue={draft?.facebookUrl} /><Field name="tiktokUrl" label="URL TikTok (HTTPS)" type="url" defaultValue={draft?.tiktokUrl} />
  </Form><p><a href="/admin/preview">Pratinjau draft tersimpan</a></p>{store && <Controls published={!!store.publishedRevisionId} publish={publishStore} unpublish={unpublishStore} />}</>;
}

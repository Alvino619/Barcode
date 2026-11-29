import Link from "next/link";
import { Form } from "./forms";

type Action = string;
export function Status({ entity }: { entity: { publishedRevisionId: string | null; draftVersion: number; publishedDraftVersion: number | null } }) {
  return <span>{!entity.publishedRevisionId ? "Draft" : entity.draftVersion === entity.publishedDraftVersion ? "Published" : "Published · perubahan draft"}</span>;
}
export function Controls({ id, published, publish, unpublish, remove, afterDelete }: { id?: string; published: boolean; publish: Action; unpublish: Action; remove?: Action; afterDelete?: string }) {
  const endpoint = (action: Action) => `${action}/${encodeURIComponent(id ?? "store")}`;
  return <div className="admin-actions"><Form endpoint={endpoint(published ? unpublish : publish)} submit={published ? "Batalkan publikasi" : "Publikasikan"} confirm={published ? "Batalkan publikasi item ini?" : undefined} />{published && <Form endpoint={endpoint(publish)} submit="Publikasikan draft" />}{remove && <Form endpoint={endpoint(remove)} submit="Hapus" redirectTo={afterDelete} confirm="Hapus item ini? Tindakan ini tidak dapat dibatalkan." />}</div>;
}
export function Search({ value, label }: { value: string; label: string }) { return <form method="get"><label htmlFor="search">{label}</label>{" "}<input id="search" name="q" defaultValue={value} />{" "}<button type="submit">Cari</button></form>; }
export function NextPage({ cursor, q }: { cursor?: string; q: string }) { return cursor ? <p><Link href={`?${new URLSearchParams({ ...(q ? { q } : {}), cursor }).toString()}`}>Halaman berikutnya</Link></p> : null; }

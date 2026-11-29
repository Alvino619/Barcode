import Storefront from '@/components/storefront';
import { loadPublicStorefront } from '@/server/storefront';

export const revalidate = 60;

export default async function Home() {
  return <Storefront data={await loadPublicStorefront()} />;
}

import Storefront from '@/components/storefront';
import { loadPublicStorefront } from '@/server/storefront';
import { notFound } from 'next/navigation';

// Generate the root on its first request, not against a build-time database.
export function generateStaticParams() {
  return [];
}

export const revalidate = 60;

export default async function Home({ params }: { params: Promise<{ slug?: string[] }> }) {
  const { slug } = await params;
  if (slug?.length) notFound();
  return <Storefront data={await loadPublicStorefront()} />;
}

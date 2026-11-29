import type { Metadata } from 'next';
import '../styles.css';

export const metadata: Metadata = { title: 'Florist', description: 'Katalog florist' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>{children}</body></html>;
}

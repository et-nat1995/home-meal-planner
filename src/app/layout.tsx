import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Our Table',
  description: 'A calmer way to plan family meals.',
};
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}

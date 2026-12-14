import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'Family Scheduler',
  description: 'Plan tygodnia dla całej rodziny',
  appleWebApp: { title: 'Rodzina', capable: true },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pl">
      <body>{children}</body>
    </html>
  );
}

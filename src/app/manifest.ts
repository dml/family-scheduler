import type { MetadataRoute } from 'next';

/** Lets phones add the app to the home screen with its own icon (Android uses these; iOS uses apple-icon.png). */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Family Scheduler',
    short_name: 'Family',
    description: 'Weekly plan for the whole family',
    start_url: '/week',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#1d4ed8',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}

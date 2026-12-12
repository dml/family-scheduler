import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // react-pdf ships its own font and layout engines; keep it out of the server bundle.
  serverExternalPackages: ['@react-pdf/renderer'],
  // The PDF route reads the TTF fonts from disk at runtime, so they must be traced into the deployment.
  outputFileTracingIncludes: {
    '/api/pdf': ['./assets/fonts/**'],
    '/api/mcp': ['./assets/fonts/**'],
  },
};

export default nextConfig;

import { existsSync } from 'node:fs';
import { env } from '../src/lib/env';
import { buildServices } from '../src/lib/factory';

/** Loads .env.local (or .env) for CLI scripts, the way Next.js does for the app. */
export function loadEnv() {
  for (const file of ['.env.local', '.env']) {
    if (existsSync(file)) {
      process.loadEnvFile(file);
      break;
    }
  }
  return env();
}

export function services() {
  return buildServices(loadEnv());
}

export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

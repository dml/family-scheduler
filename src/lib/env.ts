import { z } from 'zod';

const schema = z.object({
  APP_URL: z.string().url(),
  RP_ID: z.string().min(1),
  APP_TIMEZONE: z.string().default('Europe/Warsaw'),
  DATA_BACKEND: z.enum(['local', 'google']).default('local'),
  SESSION_SECRET: z.string().min(32, 'SESSION_SECRET must be at least 32 characters'),
  APP_ENCRYPTION_KEY: z.string().min(1, 'APP_ENCRYPTION_KEY is required'),
  APP_ENCRYPTION_KEY_VERSION: z.coerce.number().int().min(1).max(255).default(1),
  APP_ENCRYPTION_OLD_KEYS: z.string().optional().default(''),
  SETUP_CODE: z.string().optional(),
  GOOGLE_CLIENT_ID: z.string().optional(),
  GOOGLE_CLIENT_SECRET: z.string().optional(),
  GOOGLE_SERVICE_ACCOUNT_JSON_B64: z.string().optional(),
  SYSTEM_SHEET_ID: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Validated server environment. Throws a readable error listing every missing or bad variable. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  if (parsed.data.DATA_BACKEND === 'google') {
    const missing = (['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_SERVICE_ACCOUNT_JSON_B64', 'SYSTEM_SHEET_ID'] as const).filter(
      (k) => !parsed.data[k],
    );
    if (missing.length) throw new Error(`DATA_BACKEND=google needs: ${missing.join(', ')}`);
  }
  cached = parsed.data;
  return cached;
}

/** For tests only. */
export function resetEnvCache() {
  cached = undefined;
}

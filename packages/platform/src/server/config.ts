import { fileURLToPath } from 'node:url';
import { config as loadDotenv } from 'dotenv';
import type { z } from 'zod';

export class ConfigError extends Error {}

/**
 * Validates environment variables against a schema and fails with one readable message.
 * Empty strings count as "not set", so a blank line in .env falls back to the default.
 */
export function parseEnv<S extends z.ZodType>(schema: S, env: Record<string, string | undefined>): z.infer<S> {
  const clean = Object.fromEntries(Object.entries(env).filter(([, v]) => v !== undefined && v !== ''));
  const result = schema.safeParse(clean);
  if (result.success) return result.data;

  const lines = result.error.issues.map((i) => `  ${String(i.path[0])}: ${i.message}`);
  throw new ConfigError(`Invalid configuration. Fix these variables (see .env.example):\n${lines.join('\n')}`);
}

/** Loads the repository's root .env (if present), then validates process.env. */
export function loadEnv<S extends z.ZodType>(schema: S): z.infer<S> {
  loadDotenv({ path: fileURLToPath(new URL('../../../../.env', import.meta.url)), quiet: true });
  return parseEnv(schema, process.env);
}

/** Prints a ConfigError and exits; rethrows anything else. Use at the top of an app's main.ts. */
export function exitOnConfigError(e: unknown): never {
  if (e instanceof ConfigError) {
    console.error(e.message);
    process.exit(1);
  }
  throw e;
}

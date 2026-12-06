/**
 * Ops check: report whether Dashboard would verify the Supabase peer cert.
 * Does not print secrets. Exit 0 when non-Supabase or when CA is configured;
 * exit 2 when Supabase URL is used without a CA (encrypt-only).
 *
 * Usage (from Lakupak-Dashboard):
 *   npm run verify:db-tls
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { config as loadEnv } from 'dotenv';

loadEnv({ path: join(process.cwd(), '.env') });

function loadCa() {
  const fromEnv = process.env.DB_SSL_CA?.trim();
  if (fromEnv?.includes('-----BEGIN')) return { source: 'DB_SSL_CA', pem: fromEnv };
  const caPath =
    process.env.DB_SSL_CA_PATH?.trim() || join(process.cwd(), 'certs', 'supabase-ca.crt');
  if (existsSync(caPath)) {
    const pem = readFileSync(caPath, 'utf8').trim();
    if (pem.includes('-----BEGIN')) return { source: caPath, pem };
  }
  return null;
}

const dbUrl = process.env.DATABASE_URL ?? process.env.DIRECT_URL ?? '';
const isSupabase = /supabase\.(co|com)/i.test(dbUrl);
const ca = loadCa();

if (!dbUrl) {
  console.error(
    '[verify-supabase-tls] FAIL: DATABASE_URL / DIRECT_URL missing (check .env).',
  );
  process.exit(2);
}

if (!isSupabase) {
  console.log(
    '[verify-supabase-tls] DATABASE_URL is not a Supabase host — skipping CA check.',
  );
  process.exit(0);
}

if (!ca) {
  console.error(
    '[verify-supabase-tls] FAIL: Supabase URL without CA. Add certs/supabase-ca.crt or DB_SSL_CA, then redeploy.',
  );
  process.exit(2);
}

console.log(
  `[verify-supabase-tls] OK: CA loaded from ${ca.source}; runtime will use rejectUnauthorized=true.`,
);
process.exit(0);

/**
 * SEC-06: Verify tenant tables have FORCE RLS and no open theater policies
 * (USING true / WITH CHECK true without app.bypass_rls) for role-facing policies.
 *
 * Usage: node --env-file=.env scripts/verify-rls-policies.mjs
 * Uses DIRECT_URL when set (owner connection for catalog reads).
 */
import pg from 'pg';

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error('DIRECT_URL or DATABASE_URL required');
  process.exit(1);
}

const TENANT_TABLES = [
  'User',
  'Company',
  'MarketplaceUser',
  'Address',
  'Product',
  'ProductVariant',
  'VariantOption',
  'Order',
  'OrderItem',
  'Buyer',
  'Offer',
  'Supplier',
  'SalesAgent',
  'SalesTarget',
  'FieldReport',
  'FavoriteProduct',
  'OfferUsageTracking',
  'UserActivity',
  'SearchHistory',
  'AiConversation',
  'AiMessage',
];

const client = new pg.Client({ connectionString: url });
await client.connect();

const missingForce = [];
const theater = [];

for (const table of TENANT_TABLES) {
  const force = await client.query(
    `SELECT c.relforcerowsecurity AS force, c.relrowsecurity AS enabled
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = $1`,
    [table],
  );
  if (force.rowCount === 0) {
    console.warn(`[skip] table missing: ${table}`);
    continue;
  }
  const row = force.rows[0];
  if (!row.enabled || !row.force) {
    missingForce.push(table);
  }

  const policies = await client.query(
    `SELECT policyname, qual, with_check
     FROM pg_policies
     WHERE schemaname = 'public' AND tablename = $1`,
    [table],
  );
  for (const p of policies.rows) {
    const qual = String(p.qual || '').replace(/\s+/g, ' ').trim();
    const chk = String(p.with_check || '').replace(/\s+/g, ' ').trim();
    const openQual = qual === 'true' || qual === '(true)';
    const openCheck = chk === 'true' || chk === '(true)';
    // Theater: open true without mentioning bypass_rls in the expression.
    if ((openQual || openCheck) && !/bypass_rls/i.test(qual + chk)) {
      theater.push(`${table}.${p.policyname}`);
    }
  }
}

await client.end();

let failed = false;
if (missingForce.length) {
  failed = true;
  console.error('[verify-rls-policies] FORCE RLS missing/disabled:');
  for (const t of missingForce) console.error(`  - ${t}`);
}
if (theater.length) {
  failed = true;
  console.error('[verify-rls-policies] Theater USING/WITH CHECK true policies:');
  for (const t of theater) console.error(`  - ${t}`);
}

if (failed) process.exit(1);
console.log(`[verify-rls-policies] OK (${TENANT_TABLES.length} tables checked)`);

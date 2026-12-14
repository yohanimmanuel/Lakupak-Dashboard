/**
 * Read-only SEC-06/07 database role and effective RLS policy audit.
 * Run against a STAGING runtime DATABASE_URL using laku_app.
 * Does not print credentials, hostnames, or row contents.
 */
import pg from 'pg';

const { Client } = pg;
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required');
  process.exit(2);
}

const client = new Client({ connectionString: url });
let failed = false;

try {
  await client.connect();
  const role = await client.query(`
    SELECT current_user AS role_name, r.rolsuper, r.rolbypassrls,
           r.rolcanlogin
    FROM pg_roles r WHERE r.rolname = current_user
  `);
  const current = role.rows[0];
  if (!current) throw new Error('Unable to inspect runtime role');
  const restricted = current.role_name === 'laku_app'
    && !current.rolsuper && !current.rolbypassrls && current.rolcanlogin;
  console.log('Runtime role:', current.role_name);
  console.log('Restricted role verified:', restricted);
  if (!restricted) failed = true;

  const tables = await client.query(`
    SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
           c.relforcerowsecurity AS force_rls,
           pg_get_userbyid(c.relowner) = current_user AS owned_by_runtime
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
  `);
  const policies = await client.query(`
    SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
    FROM pg_policies WHERE schemaname = 'public' ORDER BY tablename, policyname
  `);
  const highRisk = [
    'User', 'Company', 'MarketplaceUser', 'Address', 'Product', 'Buyer',
    'Order', 'OrderItem', 'Supplier', 'ProductVariant', 'VariantOption',
    'Offer', 'SalesAgent', 'SalesAgentClient',
  ];
  const byTable = new Map(tables.rows.map((row) => [row.table_name, row]));
  for (const name of highRisk) {
    const table = byTable.get(name);
    if (!table) {
      console.log(`REVIEW ${name}: table absent`);
      continue;
    }
    const hasPolicies = policies.rows.some((p) => p.tablename === name);
    const ok = table.rls_enabled && !table.owned_by_runtime && hasPolicies;
    console.log(`${ok ? 'CHECK' : 'REVIEW'} ${name}: RLS=${table.rls_enabled} FORCE=${table.force_rls} policies=${hasPolicies} runtimeOwner=${table.owned_by_runtime}`);
    if (!ok) failed = true;
  }

  const risky = policies.rows.filter((p) =>
    /(^|\\W)true(\\W|$)/i.test(String(p.qual ?? '')) ||
    /(^|\\W)true(\\W|$)/i.test(String(p.with_check ?? ''))
  );
  for (const policy of risky) {
    console.log(`REVIEW broad policy: ${policy.tablename}.${policy.policyname} (${policy.cmd})`);
  }
  if (risky.length) failed = true;

  console.log(`Inspected ${tables.rows.length} tables and ${policies.rows.length} policies.`);
  console.log('Manual policy review remains required: a text scan cannot prove tenant isolation.');
} catch (error) {
  failed = true;
  console.error('Database role/policy audit failed:', error instanceof Error ? error.message : 'unknown error');
} finally {
  await client.end().catch(() => {});
}
process.exitCode = failed ? 1 : 0;

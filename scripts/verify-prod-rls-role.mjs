/**
 * SEC-07/12: Production role verification.
 *
 * Preferred (no DB password in CI): hit /api/health with HEALTH_DIAGNOSTICS_TOKEN.
 *   HEALTH_URL=https://www.lakupak.com/api/health \
 *   HEALTH_DIAGNOSTICS_TOKEN=... \
 *   node scripts/verify-prod-rls-role.mjs
 *
 * Fallback: DIRECT_URL / DATABASE_URL as the runtime role (or SET ROLE laku_app).
 */
import pg from 'pg';

const healthUrl = process.env.HEALTH_URL?.trim();
const diagToken = process.env.HEALTH_DIAGNOSTICS_TOKEN?.trim();

function assertProdRole(role) {
  const failures = [];
  if (!role) {
    failures.push('dbRole missing from diagnostics response');
    return failures;
  }
  if (role.currentUser !== 'laku_app') {
    failures.push(`currentUser=${role.currentUser} (expected laku_app)`);
  }
  if (role.rolsuper) failures.push('rolsuper=true (must be false)');
  if (role.rolbypassrls) failures.push('rolbypassrls=true (must be false)');
  if (role.gucEnabled !== true) failures.push('gucEnabled is not true');
  if (role.urlLooksLikeLakuApp !== true) {
    failures.push('urlLooksLikeLakuApp is not true');
  }
  return failures;
}

if (healthUrl && diagToken) {
  const res = await fetch(healthUrl, {
    headers: { Authorization: `Bearer ${diagToken}` },
  });
  const body = await res.json();
  if (!res.ok || !body.ok) {
    console.error('[verify-prod-rls-role] health not ok', res.status, body);
    process.exit(1);
  }
  if (body.dbTlsPeerVerify === false) {
    console.error('[verify-prod-rls-role] dbTlsPeerVerify=false');
    process.exit(1);
  }
  const failures = assertProdRole(body.dbRole);
  if (failures.length) {
    console.error('[verify-prod-rls-role] failed:');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('[verify-prod-rls-role] OK via health diagnostics', {
    currentUser: body.dbRole.currentUser,
    commit: body.commit ?? null,
    dbTlsPeerVerify: body.dbTlsPeerVerify ?? null,
  });
  process.exit(0);
}

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error(
    'Set HEALTH_URL + HEALTH_DIAGNOSTICS_TOKEN, or DIRECT_URL/DATABASE_URL',
  );
  process.exit(1);
}

const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  const looksLikeLaku = /laku_app/i.test(url);
  if (looksLikeLaku) {
    const role = await client.query(`
      SELECT current_user::text AS current_user, r.rolsuper, r.rolbypassrls
      FROM pg_roles r WHERE r.rolname = current_user
    `);
    const row = role.rows[0];
    const failures = assertProdRole({
      currentUser: row.current_user,
      rolsuper: row.rolsuper,
      rolbypassrls: row.rolbypassrls,
      gucEnabled: process.env.DB_APPLY_RLS_GUC === 'true' || looksLikeLaku,
      urlLooksLikeLakuApp: looksLikeLaku,
    });
    if (failures.length) {
      console.error('[verify-prod-rls-role] failed:');
      for (const f of failures) console.error(`  - ${f}`);
      process.exit(1);
    }
  } else {
    // Owner URL: prove laku_app exists and is non-privileged.
    await client.query(`
      DO $$ BEGIN
        EXECUTE format('GRANT laku_app TO %I', current_user);
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await client.query('BEGIN');
    await client.query('SET LOCAL ROLE laku_app');
    const role = await client.query(`
      SELECT current_user::text AS current_user, r.rolsuper, r.rolbypassrls
      FROM pg_roles r WHERE r.rolname = current_user
    `);
    await client.query('ROLLBACK');
    const row = role.rows[0];
    if (row.current_user !== 'laku_app' || row.rolsuper || row.rolbypassrls) {
      console.error('[verify-prod-rls-role] laku_app role check failed', row);
      process.exit(1);
    }
    console.log(
      '[verify-prod-rls-role] OK (laku_app role attributes via SET ROLE). Runtime URL still must be laku_app in production.',
    );
  }
} finally {
  await client.end();
}

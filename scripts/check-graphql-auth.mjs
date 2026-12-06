/**
 * SEC-06: Fail CI when GraphQL module resolvers take args.userId without an auth helper nearby.
 * Heuristic scan of modules index and marketplace resolvers files.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = join(process.cwd(), 'src', 'app', 'api', 'graphql', 'modules');
const AUTH_MARKERS = [
  'withDashboardAuth',
  'withMarketplaceAuth',
  'requireDashboardUser',
  'requireMarketplaceUser',
  'requireMarketplaceActor',
  'getAuthUserId',
  'activityOwner',
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (name === 'index.ts' || name === 'resolvers.ts') out.push(p);
  }
  return out;
}

const files = walk(root);
const failures = [];

for (const file of files) {
  const src = readFileSync(file, 'utf8');
  if (!/\buserId\s*:/.test(src)) continue;
  if (!/Query\s*:|Mutation\s*:/.test(src)) continue;
  const hasAuth = AUTH_MARKERS.some((m) => src.includes(m));
  if (!hasAuth) {
    failures.push(file.replace(process.cwd() + '\\', '').replace(process.cwd() + '/', ''));
  }
}

if (failures.length) {
  console.error('[check-graphql-auth] Modules with userId and no auth helper markers:');
  for (const f of failures) console.error(`  - ${f}`);
  process.exit(1);
}

console.log(`[check-graphql-auth] OK (${files.length} files scanned)`);

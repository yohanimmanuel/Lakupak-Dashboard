/**
 * SEC-03: Fail CI when runWithSystemBypassDb appears outside reviewed locations.
 * Allowlist uses path prefixes / exact files from docs/security/rls-bypass-classification.md.
 * To add a new site: document the class in that doc, then extend ALLOWED below.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(process.cwd(), 'src');

/** Approved prefixes (POSIX-style, forward slashes) or exact file paths under src/. */
const ALLOWED = [
  'src/lib/db.ts', // definition only
  'src/lib/auth-options.ts',
  'src/lib/googleRegisterProof.ts',
  'src/lib/clientMatching/service.ts', // trusted post-order CRM match finalize
  'src/utils/auth-helpers.ts',
  'src/utils/addressGeocodeCache.ts',
  'src/app/api/graphql/modules/common/auth.ts',
  'src/app/api/health/',
  'src/app/api/auth/',
  'src/app/api/mobile/auth/',
  'src/app/api/mobile/telemetry/',
  'src/app/api/telemetry/',
  'src/app/api/platform-admin/',
  'src/app/api/driver/',
  'src/app/api/fleet/',
  'src/app/api/marketplace/',
  'src/app/api/user-activity/metrics/',
  'src/app/api/buyers/return-stock/', // platform-admin branch
  'src/app/api/buyers/return-records-sync/', // platform-admin branch
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

function toPosix(p) {
  return p.split('\\').join('/');
}

function isAllowed(relPosix) {
  return ALLOWED.some((rule) => {
    if (rule.endsWith('/')) return relPosix.startsWith(rule);
    return relPosix === rule;
  });
}

const files = walk(SRC);
const violations = [];

for (const file of files) {
  const rel = toPosix(relative(process.cwd(), file));
  const src = readFileSync(file, 'utf8');
  if (!src.includes('runWithSystemBypassDb')) continue;
  // Definition export is allowed; skip pure import-only mention in db.ts handled by allowlist.
  if (isAllowed(rel)) continue;
  const lines = src.split(/\r?\n/);
  const hits = [];
  lines.forEach((line, i) => {
    if (line.includes('runWithSystemBypassDb') && !line.trim().startsWith('//') && !line.trim().startsWith('*')) {
      hits.push(i + 1);
    }
  });
  if (hits.length) violations.push({ file: rel, lines: hits });
}

if (violations.length) {
  console.error('[check-system-bypass-allowlist] New/unapproved runWithSystemBypassDb sites:');
  for (const v of violations) {
    console.error(`  - ${v.file}:${v.lines.join(',')}`);
  }
  console.error(
    'Add a one-line class comment, update docs/security/rls-bypass-classification.md, then extend ALLOWED in scripts/check-system-bypass-allowlist.mjs',
  );
  process.exit(1);
}

console.log(`[check-system-bypass-allowlist] OK (${files.length} files scanned)`);

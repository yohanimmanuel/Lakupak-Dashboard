import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (relative: string) => readFileSync(join(process.cwd(), relative), 'utf8');

describe('SEC-01 authenticated RLS boundary', () => {
  it('keeps authenticated database contexts out of RLS bypass', () => {
    const source = read('src/lib/db.ts');
    const start = source.indexOf('export function runAsAuthedDb');
    const end = source.indexOf('export function runWithSystemBypassDb', start);
    const wrapper = source.slice(start, end);
    expect(wrapper).toContain('bypassRls: false');
    expect(wrapper).toContain('skipRateLimit: false');
    expect(wrapper).not.toContain('bypassRls: true');
  });

  it('retains a separate server-only bootstrap bypass wrapper', () => {
    const source = read('src/lib/db.ts');
    const start = source.indexOf('export function runWithSystemBypassDb');
    const end = source.indexOf('/**', start + 20);
    const wrapper = source.slice(start, end);
    expect(wrapper).toContain('bypassRls: true');
    expect(wrapper).toContain('userId: null');
  });

  it('fails closed when an RLS-enabled query has no context', () => {
    const source = read('src/lib/rlsTransaction.ts');
    const start = source.indexOf('export async function runWithOptionalRlsTransaction');
    const end = source.indexOf('/**', start + 20);
    const wrapper = source.slice(start, end);
    expect(wrapper).toContain("throw new Error('Database security context missing')");
    expect(wrapper).not.toContain('return query(args);');
  });

  it('uses tagged Prisma raw SQL for address sequence repair', () => {
    const source = read('src/utils/addressSequence.ts');
    expect(source).toContain('prisma.$executeRaw`');
    expect(source).not.toContain('$executeRawUnsafe');
  });
});

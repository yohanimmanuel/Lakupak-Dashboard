# Supabase TLS (Dashboard)

## Default (safe for Vercel)

Connections to Supabase use TLS encryption. Peer certificate verification is
**off** until a CA is configured, because Node on Vercel often fails Supabase’s
chain with `self-signed certificate in certificate chain`.

## Trusted verification (recommended for production)

1. Download the SSL certificate from Supabase → **Database → SSL Configuration**.
2. Either:
   - Save as [`certs/supabase-ca.crt`](../../certs/supabase-ca.crt), or
   - Set `DB_SSL_CA` to the full PEM on Vercel/Render.
3. Redeploy. Confirm:
   - Local/CI: `npm run verify:db-tls` exits 0.
   - Live: `GET /api/health` includes `"dbTlsPeerVerify": true` when using a Supabase URL.
4. Optionally set `DB_SSL_REJECT_UNAUTHORIZED=true` (redundant once a CA is loaded;
   the runtime enables `rejectUnauthorized: true` automatically when a CA is present).

Do **not** enable strict verify without a CA — login and `/api/health` will fail.

## Related

- Runtime: [`src/lib/db.ts`](../../src/lib/db.ts)
- Install notes: [`certs/README.md`](../../certs/README.md)

# Supabase TLS CA

Download your project’s **SSL certificate** from Supabase:

**Project Settings → Database → SSL Configuration → Download certificate**

Save it here as `supabase-ca.crt` (PEM), **or** paste the PEM into the
`DB_SSL_CA` environment variable on Vercel/Render.

Then set:

```text
DB_SSL_REJECT_UNAUTHORIZED=true
```

Without a CA file/`DB_SSL_CA`, the Dashboard still encrypts Supabase connections
but does not verify the peer certificate (required for Vercel’s CA bundle).
Do **not** set `DB_SSL_REJECT_UNAUTHORIZED=true` until the CA is installed —
that recreates the production login outage (`self-signed certificate in certificate chain`).

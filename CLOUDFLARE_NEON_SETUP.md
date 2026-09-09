# Bidzy free hosting setup

The Cloudflare Worker serves the React build and handles every `/api` request. Neon stores all permanent business records.

## Create the free Neon database

1. Create a project at `https://console.neon.tech`.
2. In the Neon SQL Editor, run the complete contents of `db/schema.sql` once.
3. Copy the pooled PostgreSQL connection string and keep it private.

## Test locally

1. Copy `.dev.vars.example` to `.dev.vars`.
2. Add the Neon connection string and strong secrets to `.dev.vars`.
3. Run `npm run dev:cloud`.
4. Sign in with `admin@bidzy.com.ng` and `ADMIN_PASSWORD`.
5. The first login creates the administrator only when the database has none and requires a password change.

Never commit `.dev.vars`, database URLs, JWT secrets, or passwords.

## Prepare Cloudflare

1. Create a free Cloudflare account and run `npx wrangler login`.
2. Save production secrets with `npx wrangler secret put DATABASE_URL`, `npx wrangler secret put JWT_SECRET`, and `npx wrangler secret put ADMIN_PASSWORD`.
3. Validate with `npm run check:cloud`.
4. Deploy only when approved with `npm run deploy:cloud`.

After deployment, add `bidzy.com.ng` as a custom domain in Cloudflare. Domain registration and renewal remain separate.

## Backups

An authenticated administrator can download a JSON backup from `/api/admin/export`. Keep regular copies outside Neon.

The existing Python/SQLite backend remains available for local fallback. Cloud hosting uses `worker/index.ts` and Neon, not SQLite or PHP.

# Bidzy lightweight synchronization service

This Worker stores the reporting copy of branch products and completed sales. Branch laptops remain operational with their local SQLite databases when the internet is unavailable.

## One-time Cloudflare setup

1. Sign in with `npx wrangler login`.
2. Create the database with `npx wrangler d1 create bidzy-sync`.
3. Copy the returned database ID into `wrangler.sync.jsonc`.
4. Apply the schema with `npx wrangler d1 execute bidzy-sync --remote --config wrangler.sync.jsonc --file db/sync-schema.sql`.
5. Create two different strong random secrets:
   - `npx wrangler secret put SYNC_API_KEY --config wrangler.sync.jsonc`
   - `npx wrangler secret put CEO_API_KEY --config wrangler.sync.jsonc`
6. Validate with `npm run check:sync`.
7. Deploy with `npm run deploy:sync`.

## Configure each branch laptop

Version 2.5.0 and later require no manual Cloudflare configuration. Each installation automatically creates a unique device ID, private device credential, and six-digit activation code, then connects to the Bidzy synchronization Worker.

The CEO matches the activation code in **Registered Laptops**, assigns the correct branch, and approves the installation. The device can synchronize only after approval. Older installations using `SYNC_API_KEY` remain supported during migration.

Never commit real synchronization or CEO keys to GitHub. The CEO key must not be installed on branch laptops.

## Data and security behavior

- Every event has a UUID and is accepted idempotently, so retrying cannot duplicate a sale.
- Upload batches are limited to 100 events.
- Device credentials are stored in Cloudflare only as SHA-256 hashes.
- An approved device can download staff accounts and products only for its assigned branch.
- Branch applications retain unacknowledged events locally and retry later.
- `/api/ceo/summary`, `/api/ceo/sales`, and `/api/ceo/export` require the separate CEO key.
- The cloud database is a reporting copy. Full branch recovery still uses the local encrypted backup feature.

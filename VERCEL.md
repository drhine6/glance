# Glance on Vercel

This fork uses one Vercel project with two production domains. Set APP_URL and CONTENT_URL to distinct HTTPS origins without trailing slashes. Update the host matchers and the content security policy in vercel.json to match. The Node function dispatches by origin and strips cookies and authorization from content requests. Use unrelated domains so uploaded scripts cannot set cookies for the app.

## Provisioning

1. Connect a private Vercel Blob store and a Turso database in the same region as the function. The production environment needs BLOB_READ_WRITE_TOKEN, TURSO_DATABASE_URL and TURSO_AUTH_TOKEN. Sessions and rate limits use the glance_kv table in Turso.
2. Set ALLOWED_HD to the Workspace domain, SUPERADMIN_EMAIL to the first administrator and WRITE_FREEZE to 0. Generate independent random 32-byte values for SESSION_SECRET, CONTENT_TOKEN_SECRET, BOOTSTRAP_TOKEN and CRON_SECRET. Keep all credentials out of source control and preview deployments.
3. Run `bun install --frozen-lockfile` and `node server/migrate.mjs` with production Turso credentials in the environment before deploying. Re-run the migration command when upstream adds migrations. Back up before upgrading. Applied migrations are recorded in glance_migrations.
4. Deploy the repository root. The build script generates the client assets, bundles the Worker entry points for Node and builds the SPA. Verify /api/health and /api/config.
5. Open /login and use the one-time bootstrap token. Set up Google OAuth for ongoing access with GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET and register the app origin plus /api/auth/callback. Generic OIDC is also supported by the upstream app. See [DEPLOY.md](DEPLOY.md). The bootstrap session expires after 24 hours.

## Verification and limits

With Node 24 and Bun installed, run `sh server/build.sh` followed by `node --test server/adapter.check.mjs`. The check uses a disposable local SQLite database.

The standard Vercel request limit applies to the entire multipart upload, including overhead. Keep deployments below 4.5 MB. The original CLI works for small deployments. This port does not enable Durable Object realtime updates, glance.db, Workers AI, Slack image rendering or server-side PDF rendering. Use browser print for PDF. Daily and hourly Vercel cron routes require CRON_SECRET.

## External guests

Keep ALLOWED_HD set to the employee Workspace domain. The OAuth client must allow external Google accounts. Check Google Auth Platform → Audience for the project before inviting contractors. In testing mode, add the invited addresses as Google test users if required. Changing the audience can affect other clients in the same Google project.

In Admin → Guests, save a Gmail or Google Workspace address, then copy the guest sign-in link and send it to the invitee. The link is reusable and carries no credential. Glance checks the verified address and binds the first successful sign-in to the Google account ID. There is no automated email delivery.

- Select group spaces to include their current and future team and members pages. Private pages require direct sharing. With no spaces selected, use Share on an individual page. Direct shares give review access only.
- Guests use a separate dashboard and can comment. They cannot browse the employee directory, team feed or other spaces. Guest publishing is optional and limited to a single Markdown document per deployment in an assigned space. Glance forces members visibility and escapes embedded HTML because the content domain is shared.
- Dates expire at the end of the selected UTC day. Saving a change invalidates previous sessions and signed links. Revoke also removes direct page shares. Past comments and published pages remain.
- Run `node --test server/*.check.mjs` after building the server bundle. The guest test uses local SQLite, in-memory files and a simulated Google token exchange.

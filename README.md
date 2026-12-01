PeppyPress uses Next.js App Router, npm, Tailwind CSS 4, shadcn/ui, **Prisma 7.10.1**, **Better Auth 1.7.29**, and **PostgreSQL 18**. Next.js runs directly on the host; Docker Compose runs only PostgreSQL. No deployed Railway PostgreSQL version was documented, so the local image is pinned to the supported major `postgres:18`.

## First run locally

Use Node.js 22.12+ or 24 and Docker Desktop with its Linux engine running. From this repository:

```bash
npm run env:setup
npm ci
npm run db:up
npm run db:migrate
npm run dev
```

Open `http://localhost:3000`. `env:setup` copies `.env.example` into `.env.local` if absent, preserving an existing effective auth secret from the shell or `.env`. It generates random bytes only when no secret exists. Existing settings and nonempty local secrets are preserved and never printed. Alternatively copy `.env.example` manually and generate your local secret with `node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"`.

The local example is `postgresql://peppypress:peppypress_local@127.0.0.1:5432/peppypress`. These example database credentials are for localhost development only. Compose, Prisma CLI, operator scripts, and Next.js use `.env.local`; explicit shell environment variables take precedence. Prisma configuration also loads `.env` after `.env.local`. Keep `.env.local` as the single local settings file rather than adding conflicting Next.js environment files.

`POSTGRES_PORT` controls the localhost-only published port. If 5432 is occupied, update both `POSTGRES_PORT` and the port in `DATABASE_URL`; database commands validate matching host, port, credentials, and database rather than silently choosing another target. Changing credentials in an already-initialized volume does not change PostgreSQL roles: update those roles deliberately using the existing credentials, keeping the volume.

```bash
npm run db:down    # stop PostgreSQL, preserve container and named volume
npm run db:up      # start/reuse it and wait until pg_isready reports healthy
npm run db:logs    # follow PostgreSQL logs; Ctrl+C stops log following
```

Compose uses `peppypress-local_postgres_data`, mounted at `/var/lib/postgresql` as required by PostgreSQL 18's versioned data layout. No app container, database reset, or volume-deletion command is part of the workflow.

## Public navigation and brand theme

The public header lives in `components/public-header.tsx`, with interactive desktop and mobile navigation in `components/public-navbar.tsx`. It is mounted only in `app/(public)/layout.tsx`; put future authenticated pages in a separate route group to give them their own navigation. The existing homepage URL remains `/`.

Edit labels and destinations in `lib/public-navigation.ts`. Entries with `href: null` are omitted and empty groups hidden. The landing navigation links to Services, How it works, Channels and FAQs. Its primary action, **Tell us about your shop**, goes to `/#enquiry`; Log in uses `/sign-in`. Self-service registration remains at `/sign-up`, separate from booking managed support. The mobile Sheet closes after selection; desktop navigation appears from 1280px to leave room for the enquiry action.

The header pairs `public/peppypress-icon.png` (extracted from the approved favicon) with a text wordmark. A full approved logo can be placed at `public/peppypress-logo.svg` and used in `components/brand.tsx`.

The public footer is mounted once in `app/(public)/layout.tsx`; seller/admin layouts keep their own navigation. `components/public-footer.tsx` is a server component with hourly caching for the current copyright year. It reuses the icon, a light text wordmark, and shadcn Button on scoped aubergine/mint theme tokens. Footer groups and legal destinations live in `lib/public-footer.ts`. Workflow links now lead to real homepage service sections, with availability explained there. FAQs, Contact and Our approach also use homepage sections. Accounting, dedicated help/company pages, Terms, Privacy, Cookies and verified social profiles remain absent; no placeholder or YouTube links are rendered.

## Landing page and enquiries

`app/(public)/page.tsx` explains the intended creative and managed service, with editable service, channel and FAQ copy in `lib/marketing-content.ts`. `components/marketing/product-visual.tsx` reuses the original `public/images/sunday-stems.svg` illustration across an art-print example. This is explicitly an illustrative service workflow, not a live automated product interface. A generated `opengraph-image.tsx` provides the social preview. The page reuses the shadcn theme, header, footer, fonts and buttons. Interactive behaviour is confined to the existing navigation, native FAQ disclosure controls and the enquiry form.

Etsy, eBay and Shopify are labelled **Planned support**. Channel publishing, production/fulfilment, promotion, fees and design rights require an agreed scope. The current private workspace supports draft listings; account creation does not book the service or connect sales channels. No prices, testimonials, performance claims, partnerships, analytics provider or complete accounting service were invented. The 144-task checklist and the three referenced product scope documents were not present in this repository.

The primary conversion is a five-field enquiry, not registration. `POST /api/enquiries` stores a `ShopEnquiry` only after server validation and an atomic transaction. It uses the existing **DATABASE_URL**, **BETTER_AUTH_URL** (exact public application origin) and **BETTER_AUTH_SECRET** (32+ characters, also used for domain-separated anonymous rate fingerprints). These are already documented in `.env.example`; no new external email credentials are required to store enquiries. In Railway, use the deployed HTTPS origin for `BETTER_AUTH_URL`. The existing `AUTH_TRUST_RAILWAY_PROXY=true` option trusts only the Railway `X-Real-IP` header for the additional per-IP limit; never enable it behind an untrusted proxy.

Run `npm run db:migrate` against the configured local database. Migration `20261201083545_shop_enquiries` adds only enquiry and enquiry-rate-limit tables and constraints; existing accounts and seller records are preserved. After reviewing the migration, deploy it on Railway with the existing release command `npm run db:migrate:deploy`. No Railway migration was run during implementation.

Missing configuration shows an unavailable form. A failed database write returns a visible retryable error and never a success message. Only a successful commit returns 201. The API accepts same-origin JSON, limits body size, validates optional HTTP(S) shop URLs without credentials, rejects the honeypot and enforces three enquiries per 15 minutes per normalised email (plus trusted IP when enabled). Rate keys use HMACs; raw IP addresses are not stored. No public GET endpoint exposes enquiries.

Enquiries are stored in PostgreSQL; **no email notification or automatic reply is sent**. Review them through the `ShopEnquiry` model using your database client or `npx prisma studio --config prisma7.config.ts` on a trusted operator machine. Arrange an operator review process before inviting enquiries. There is no admin enquiry-management screen in this landing-page change. Rate-limit rows contain only a hashed key, count and window timestamp; an operator can remove expired rows as routine database maintenance. Enquiries include personal information, so keep database access restricted and establish your retention and privacy information before launch. Add the genuine Privacy destination to the form and footer when it exists.

Brand tokens are in `app/globals.css`, including success surfaces, input borders, opaque keyboard focus outlines, and the existing automatic system dark mode. Light mode uses the supplied brand colors. Dark mode uses lighter violet for readable primary text and focus. Primary buttons use opaque hover colors to maintain contrast. Shared components are configured by `components.json`; add more with `npx shadcn add <component>` following the [official existing Next.js setup](https://ui.shadcn.com/docs/installation/next).

Run the project checks with:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

The starter uses `next/font/google` for Geist fonts, so its first production build requires access to Google Fonts.

The landing page is checked with Playwright and Edge in light and system dark modes at 320, 375, 768, 1024, 1280 and 1440px. Checks cover anchor links, responsive navigation, native FAQ keyboard controls and enquiry form states. Primary button text contrast is 5.96:1 in light mode and 6.21:1 in dark mode; mint and aubergine are used together for highlights. The new enquiry tests run against disposable PostgreSQL, including validation, durability, rate-limit concurrency and real database failures.

## Prisma and migrations

The CLI, Client, and `@prisma/adapter-pg` are pinned to 7.10.1. Better Auth's [Prisma adapter documentation](https://better-auth.com/docs/adapters/prisma) currently supports Prisma 7 and explicitly excludes Prisma 8. Prisma 7.10 uses `prisma7.config.ts`, an explicit generated-client output at `generated/prisma`, and the PostgreSQL driver adapter. Client generation runs after installation and before development, type-checks, tests, and builds. The server reuses a single Prisma Client, retaining it through development hot reloads.

`prisma/schema.prisma` contains both auth models and the Listing, Shop, Order, MarketplaceConnection, and AdminRoleAudit models. Better Auth's roles and plugins were configured before running its schema generator, and the generated auth models were merged with the application models. Physical table/column mappings preserve existing user IDs and record ownership. Database CHECK constraints and composite ownership foreign keys are included in the checked-in initial migration.

```bash
npm run db:migrate -- --name describe_your_change
npm run db:generate
```

`db:migrate` wraps actual `prisma migrate dev`, restricted to the configured localhost Compose database; `--name` and `--create-only` are supported. It does not use `db push`, reset the database, or apply migrations during app startup. Commit schema changes and new files under `prisma/migrations` together. Never modify an already-applied migration.

The initial migration is `20261130222008_initial_auth_and_seller`. The earlier `migrations/001_auth.sql`, `migrations/002_seller_resources.sql`, and their historical runner are preserved; new development/deployment uses **Prisma's migration history only**. No existing persistent users or app tables were found in the new local Compose database.

For an existing database created by the historical SQL runner, do not reset it or run the initial CREATE TABLE migration over it. First back it up and compare its schema read-only against Prisma:

```bash
npx prisma migrate diff --config prisma7.config.ts --from-config-datasource --to-schema prisma/schema.prisma --exit-code
```

After explicitly reconciling any differences while preserving IDs, foreign keys, and legitimate admin assignments, baseline that existing database with `npx prisma migrate resolve --config prisma7.config.ts --applied 20261130222008_initial_auth_and_seller`. This records history without replaying the baseline SQL. Review the additional CHECK constraints separately because Prisma cannot represent them in the model. Do not baseline a schema that has not been checked.

## Authentication and permissions

The implementation follows Better Auth 1.7.29's [Next.js integration](https://better-auth.com/docs/integrations/next), [Admin plugin](https://better-auth.com/docs/plugins/admin), [email/password](https://better-auth.com/docs/authentication/email-password), and [Google provider](https://better-auth.com/docs/authentication/google) documentation. Email/password registration, verification/resend, sign-in, password recovery, and sign-out use the public auth pages and `/api/auth/[...all]`. Verification/reset emails use [Resend](https://resend.com/docs/send-with-nodejs); configure a verified sender domain. There is no development verification bypass or email token logging. Google is enabled only when both credentials are present; email/password remains available independently.

All self-service accounts receive `seller` on the server, including Google user creation. Signup/profile role input is ignored and a database creation hook forces the seller role. Only `admin` and `seller` are valid stored platform roles. Existing admins are not downgraded by login, repeated registration, migration, or the promotion command.

`/dashboard` requires a verified seller session. `/admin` requires a verified admin session. Both layouts and pages check at request time; APIs and Server Actions check independently. Sessions read current database roles rather than trusting cached role cookies. Password reset expires after one hour, invalidates old sessions, and its token is single use. Sign-out revokes the session.

Admins have only the Admin plugin's `user:list` permission for the implemented read-only account directory (`/admin`, `/api/admin/users`); sellers have no plugin admin permissions. No impersonation, user deletion/creation, bans, role changes, or administration of other users' sessions is granted. Platform admins have no implicit seller-record access. Promotion is an operator command, never a public endpoint or startup hook.

Seller data uses Prisma queries scoped by session ownership for every read/write. IDs, ownership, and roles submitted by clients cannot change ownership. Foreign/unknown IDs return 404. Composite foreign keys prevent cross-owner shop/listing relationships. No workspace model existed, so sharing is owner-only until explicit workspace membership is implemented. The dashboard creates draft listings through an independently guarded Server Action. The seller JSON API exposes collections `/api/seller/{listings|shops|orders|connections}` (`GET`/`POST`) and `/{id}` (`GET`/`PATCH`/`DELETE`), with same-origin writes and bounded input.

Marketplace connections are separate from Google login accounts. Etsy records are pending, owner-scoped metadata only; they do not claim an authorised shop connection. Generic CRUD cannot submit credentials or change a connection to authorised. A dedicated marketplace OAuth flow and encrypted credential store are needed before marketplace synchronisation is enabled.

## Environment settings

Use different databases **and different auth secrets** for local development, Railway development, and production. Keep each environment's secret stable across its own deployments/replicas. Do not copy `.env.local` or its example database credentials to Railway. Real environment files, generated Prisma Client, and database dumps are ignored by Git; `.env.example` contains placeholders/local examples only.

| Variable | Purpose |
| --- | --- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `POSTGRES_PORT` | Local Compose database and published port. |
| `DATABASE_URL` | This environment's PostgreSQL URL; set a Railway service reference in each Railway environment. |
| `BETTER_AUTH_URL` | Public origin: locally `http://localhost:3000`, otherwise the environment's stable HTTPS domain. |
| `BETTER_AUTH_SECRET` | Random auth secret unique to this environment. |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL` | Resend key and sender on a verified domain. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Optional Google Web OAuth client credentials; both enable Google. |
| `AUTH_TRUST_RAILWAY_PROXY` | `false` locally; `true` only behind Railway's public HTTP edge. |

Google authorised redirect URIs must match the environment's origin:

- Local: `http://localhost:3000/api/auth/callback/google`
- Railway development: `https://YOUR-DEVELOPMENT-DOMAIN/api/auth/callback/google`
- Production: `https://YOUR-PRODUCTION-DOMAIN/api/auth/callback/google`

The Railway proxy flag uses only the edge-managed `X-Real-IP` header, following its [network specification](https://docs.railway.com/networking/public-networking/specs-and-limits). It assumes public traffic reaches the app through that edge and private-network callers are trusted. It does not trust arbitrary `X-Forwarded-For` chains. With the flag false, direct local clients share a per-path rate bucket; rate limiting remains enabled. Auth rate-limit state is stored in PostgreSQL.

## First administrator

1. Configure Resend, create the specifically chosen account at `/sign-up`, and verify its email. It starts as a seller.
2. Sign in and open `/api/auth/get-session`; copy only `user.id`.
3. In a server/operator shell with the intended database environment, run:

   ```bash
   npm run auth:promote -- --user-id CHOSEN_USER_ID --email chosen-account@example.com
   ```

Both values must match one existing, verified account. Promotion uses a Prisma transaction, preserves the user ID/ownership records, writes an audit row, and revokes existing sessions. Running it again is a no-op. Sign in again and open `/admin`; the dashboard callback redirects admins there automatically.

## Railway deployment

Configure each Railway environment separately with its own PostgreSQL service, URL, auth secret, Resend settings, public origin, and optional Google credentials. Set the app's build command to `npm run build`, start command to `npm run start`, and **Pre-deploy Command to `npm run db:migrate:deploy`** (actual `prisma migrate deploy`). Include development dependencies in the install/build image so the pinned Prisma CLI is available for the pre-deploy step; do not use an unpinned global CLI. Keep `prisma/`, `prisma7.config.ts`, and operator scripts in the image.

The [pre-deploy step](https://docs.railway.com/deployments/pre-deploy-command) has private-network/database access and blocks deployment on migration failure. Build and app startup do not run migrations. For promotion, open an SSH shell inside the correct app service/environment (`railway ssh --service <APP_SERVICE_NAME>`) and run the same explicit first-admin command from the app root. No Railway database mutations are performed by local verification.

## Verification and changed-file map

Local verification starts Compose PostgreSQL, uses real Prisma migrations, and checks a newly created smoke row survives stop/restart without resetting the database. `npm test` creates its own disposable local PostgreSQL clusters, applies Prisma migrations through `migrate deploy`, and removes only those test clusters. It never uses Railway. Test email callbacks are captured in memory, never sent externally. Live Resend delivery and a complete Google consent/callback require real credentials.

- Docker/environment: `compose.yaml`, `.env.example`, `.gitignore`, `scripts/local-db.mjs`, `scripts/local-settings.mjs`, `scripts/setup-local-env.mjs`.
- Prisma: `prisma7.config.ts`, `prisma/schema.prisma`, `prisma/migrations/*`, `lib/prisma-client.ts`, `lib/db.ts`, `scripts/prisma-local.mjs`.
- Authentication: `lib/auth.ts`, `lib/auth/*`, `lib/auth-client.ts`, auth/admin API routes, public auth pages, `components/auth/*`, and `components/sign-out-button.tsx`.
- Access/UI: seller/admin layouts and pages, dashboard action, `lib/data/*`, seller API routes, and `lib/public-navigation.ts`.
- Tooling/tests: package and lock files, TypeScript/ESLint config, `scripts/promote-admin.mjs`, auth-schema generation helper, and `tests/*`.

The Prisma config's Effect dependency is overridden to patched 3.22.1, keeping Prisma 7 while resolving the dependency's published ReDoS advisory.

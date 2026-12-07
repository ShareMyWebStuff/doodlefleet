DoodleFleet uses Next.js App Router, npm, Tailwind CSS 4, shadcn/ui, **Prisma 7.10.1**, **Better Auth 1.7.29**, and **PostgreSQL 18**. Next.js runs directly on the host; Docker Compose runs only PostgreSQL. No deployed Railway PostgreSQL version was documented, so the local image is pinned to the supported major `postgres:18`.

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

The local example is `postgresql://doodlefleet:doodlefleet_local@127.0.0.1:5432/doodlefleet`. These example database credentials are for localhost development only. Compose, Prisma CLI, operator scripts, and Next.js use `.env.local`; explicit shell environment variables take precedence. Prisma configuration also loads `.env` after `.env.local`. Keep `.env.local` as the single local settings file rather than adding conflicting Next.js environment files.

`POSTGRES_PORT` controls the localhost-only published port. If 5432 is occupied, update both `POSTGRES_PORT` and the port in `DATABASE_URL`; database commands validate matching host, port, credentials, and database rather than silently choosing another target. Changing credentials in an already-initialized volume does not change PostgreSQL roles: update those roles deliberately using the existing credentials, keeping the volume.

```bash
npm run db:down    # stop PostgreSQL, preserve container and named volume
npm run db:up      # start/reuse it and wait until pg_isready reports healthy
npm run db:logs    # follow PostgreSQL logs; Ctrl+C stops log following
```

Compose uses `${COMPOSE_PROJECT_NAME}_postgres_data`, mounted at `/var/lib/postgresql` as required by PostgreSQL 18's versioned data layout. New installations default to `doodlefleet-local`. Existing installations must retain their original `COMPOSE_PROJECT_NAME`, database credentials and database name in `.env.local` to keep using their existing container and volume. Normal startup preserves existing data and the named volume. The optional development reset is documented below; no volume-deletion command is needed.

## Public navigation and brand theme

The public header lives in `components/public-header.tsx`, with interactive desktop and mobile navigation in `components/public-navbar.tsx`. It is mounted only in `app/(public)/layout.tsx`; put future authenticated pages in a separate route group to give them their own navigation. The existing homepage URL remains `/`.

Edit labels and destinations in `lib/public-navigation.ts`. Entries with `href: null` are omitted and empty groups hidden. The landing navigation links to Services, How it works, Channels and FAQs. Its primary action, **Tell us about your shop**, goes to `/#enquiry`; Log in uses `/sign-in`. Self-service registration remains at `/sign-up`, separate from booking managed support. The mobile Sheet closes after selection; desktop navigation appears from 1280px to leave room for the enquiry action.

The shared brand component uses the supplied full logo at `public/doodlefleet-logo.png`, displayed on warm white so its navy wordmark remains readable in every theme. The supplied symbol at `public/doodlefleet-icon.png` also supplies `app/favicon.ico`, `app/icon.png` and `app/apple-icon.png`. The palette uses midnight navy `#14263D`, ocean teal `#007E80`, tangerine `#FF8055` and warm white `#FAF9F6`, with accessible semantic variants for dark mode.

The rebrand preserves historical migration SQL, stored financial/provider identifiers, audit keys and cryptographic namespaces so existing records and encrypted credentials remain usable. New backups and handover manifests use DoodleFleet format identifiers; legacy packages remain readable with their original integrity checks. Existing local database credentials and Compose project names stay in `.env.local`; new installations use the DoodleFleet defaults in `.env.example`.

The public footer is mounted once in `app/(public)/layout.tsx`; seller/admin layouts keep their own navigation. `components/public-footer.tsx` is a server component with hourly caching for the current copyright year. It uses the supplied full logo on warm white and shadcn Button on scoped navy/tangerine theme tokens. Footer groups and legal destinations live in `lib/public-footer.ts`. Workflow links now lead to real homepage service sections, with availability explained there. FAQs, Contact and Our approach also use homepage sections. Accounting, dedicated help/company pages, Terms, Privacy, Cookies and verified social profiles remain absent; no placeholder or YouTube links are rendered.

## Landing page and enquiries

`app/(public)/page.tsx` explains the intended creative and managed service, with editable service, channel and FAQ copy in `lib/marketing-content.ts`. `components/marketing/product-visual.tsx` reuses the original `public/images/sunday-stems.svg` illustration across an art-print example. This is explicitly an illustrative service workflow, not a live automated product interface. A generated `opengraph-image.tsx` provides the social preview. The page reuses the shadcn theme, header, footer, fonts and buttons. Interactive behaviour is confined to the existing navigation, native FAQ disclosure controls and the enquiry form.

Etsy, eBay and Shopify are labelled **Planned support**. Channel publishing, production/fulfilment, promotion, fees and design rights require an agreed scope. The current private workspace supports draft listings; account creation does not book the service or connect sales channels. No prices, testimonials, performance claims, partnerships, analytics provider or complete accounting service were invented. The 144-task checklist and the three referenced product scope documents were not present in this repository.

The primary conversion is a five-field enquiry, not registration. `POST /api/enquiries` stores a `ShopEnquiry` only after server validation and an atomic transaction. It uses the existing **DATABASE_URL**, **BETTER_AUTH_URL** (exact public application origin) and **BETTER_AUTH_SECRET** (32+ characters, also used for domain-separated anonymous rate fingerprints). These are already documented in `.env.example`; no new external email credentials are required to store enquiries. In Railway, use the deployed HTTPS origin for `BETTER_AUTH_URL`. The existing `AUTH_TRUST_RAILWAY_PROXY=true` option trusts only the Railway `X-Real-IP` header for the additional per-IP limit; never enable it behind an untrusted proxy.

Run `npm run db:migrate` against the configured local database. Migration `20261201083545_shop_enquiries` adds only enquiry and enquiry-rate-limit tables and constraints; existing accounts and seller records are preserved. After reviewing the migration, deploy it on Railway with the existing release command `npm run db:migrate:deploy`. No Railway migration was run during implementation.

Missing configuration shows an unavailable form. A failed database write returns a visible retryable error and never a success message. Only a successful commit returns 201. The API accepts same-origin JSON, limits body size, validates optional HTTP(S) shop URLs without credentials, rejects the honeypot and enforces three enquiries per 15 minutes per normalised email (plus trusted IP when enabled). Rate keys use HMACs; raw IP addresses are not stored. No public GET endpoint exposes enquiries.

Enquiries are stored in PostgreSQL; **no email notification or automatic reply is sent**. Review them through the `ShopEnquiry` model using your database client or `npx prisma studio --config prisma7.config.ts` on a trusted operator machine. Arrange an operator review process before inviting enquiries. There is no admin enquiry-management screen in this landing-page change. Rate-limit rows contain only a hashed key, count and window timestamp; an operator can remove expired rows as routine database maintenance. Enquiries include personal information, so keep database access restricted and establish your retention and privacy information before launch. Add the genuine Privacy destination to the form and footer when it exists.

Brand tokens are in `app/globals.css`, including success surfaces, input borders, opaque keyboard focus outlines, and the existing automatic system dark mode. Light mode uses the supplied brand colors. Dark mode uses lighter teal for readable primary text and tangerine keyboard focus. Primary buttons use opaque hover colors to maintain contrast. Shared components are configured by `components.json`; add more with `npx shadcn add <component>` following the [official existing Next.js setup](https://ui.shadcn.com/docs/installation/next).

Run the project checks with:

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

The starter uses `next/font/google` for Geist fonts, so its first production build requires access to Google Fonts.

The landing page is checked with Playwright and Edge in light and system dark modes at 320, 375, 768, 1024, 1280 and 1440px. Checks cover anchor links, responsive navigation, native FAQ keyboard controls and enquiry form states. The DoodleFleet palette has primary button text contrast of 4.89:1 in light mode and 8.33:1 in dark mode; tangerine and navy are paired for highlights. The new enquiry tests run against disposable PostgreSQL, including validation, durability, rate-limit concurrency and real database failures.

## Prisma and migrations

The CLI, Client, and `@prisma/adapter-pg` are pinned to 7.10.1. Better Auth's [Prisma adapter documentation](https://better-auth.com/docs/adapters/prisma) currently supports Prisma 7 and explicitly excludes Prisma 8. Prisma 7.10 uses `prisma7.config.ts`, an explicit generated-client output at `generated/prisma`, and the PostgreSQL driver adapter. Client generation runs after installation and before development, type-checks, tests, and builds. The server reuses a single Prisma Client, retaining it through development hot reloads.

`lib/prisma-pg.ts` serializes queries within each transaction connection, including Prisma's internal relation queries, while separate pooled connections remain concurrent. Repository reads also await transaction queries in order. This avoids pg 8.23's query-overlap deprecation warning without hiding warnings or changing transaction locks. After changing the database adapter, restart `npm run dev` so the cached development client is recreated. `tests/prisma-transactions.integration.test.ts` checks real driver calls, relation loading, rollback recovery and concurrency across separate connections using disposable PostgreSQL.

`prisma/schema.prisma` contains both auth models and the Listing, Shop, Order, MarketplaceConnection, and AdminRoleAudit models. Better Auth's roles and plugins were configured before running its schema generator, and the generated auth models were merged with the application models. Physical table/column mappings preserve existing user IDs and record ownership. Database CHECK constraints and composite ownership foreign keys are included in the checked-in initial migration.

```bash
npm run db:migrate -- --name describe_your_change
npm run db:generate
```

`db:migrate` wraps actual `prisma migrate dev`, restricted to the configured localhost Compose database; `--name` and `--create-only` are supported. It does not use `db push`, reset the database, or apply migrations during app startup. Commit schema changes and new files under `prisma/migrations` together. Never modify an already-applied migration.

To start again with an empty local development database, stop the app and workers, ensure PostgreSQL is running, then run:

```bash
npm run db:reset
```

This **deletes all local application data** and reapplies every checked-in Prisma migration, using `prisma7.config.ts` and the existing localhost settings guard. Prisma asks for confirmation. For an intentional noninteractive reset, use `npm run db:reset -- --force`. Remote targets and configuration/schema overrides are rejected. [Prisma 7 reset documentation](https://www.prisma.io/docs/cli/v7/migrate/reset) describes the reset and migration replay; seeds are not run automatically.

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

Seller data uses Prisma queries scoped by the verified seller's personal workspace for every read/write. `lib/data/workspaces.ts` resolves or provisions that workspace using only the session user; a database unique owner key and conflict recovery handle concurrent first requests. IDs, ownership, workspace IDs and roles submitted by clients cannot change scope. Foreign/unknown IDs return 404. Composite foreign keys enforce matching workspace owners and same-workspace shop/listing relationships. PP-003 adds explicit delegated draft access through separate workspace URLs, described below. The dashboard creates draft listings through an independently guarded Server Action. The seller JSON API exposes collections `/api/seller/{listings|shops|orders|connections}` (`GET`/`POST`) and `/{id}` (`GET`/`PATCH`/`DELETE`), with same-origin writes and bounded input. Existing URLs, request fields and response shapes are preserved; callers do not provide a workspace ID.

Marketplace connections are separate from Google login accounts. Etsy records are pending, owner-scoped metadata only; they do not claim an authorised shop connection. Generic CRUD cannot submit credentials or change a connection to authorised. A dedicated marketplace OAuth flow and encrypted credential store are needed before marketplace synchronisation is enabled.

## PP-001: seller shell and navigation

The authenticated seller layout in `app/(seller)/layout.tsx` provides a desktop navigation row and a mobile shadcn Sheet below 768px. The three destinations are defined together in `components/seller/seller-navigation.tsx`: Home (`/dashboard`), Your listings (`/dashboard#your-listings`) and Create a draft (`/dashboard#create-draft`). These use existing dashboard content; no unavailable listing editor, shop, order or marketplace pages are advertised. Brand still links to the public homepage. Sign out remains available on desktop and inside the mobile menu.

`components/seller/seller-header.tsx` shares the active destination between desktop and mobile navigation, including direct hash links, refresh and browser history. The header and portalled mobile menu use the `.seller-workspace-chrome` navy palette scoped in `app/globals.css`, with light text, a teal active indicator and tangerine keyboard focus outlines in either system theme. The shared `seller-footer.tsx` aligns its compact brand and copyright with the dashboard, refreshing its current year hourly. The seller layout uses a growing content column to place the footer at the viewport bottom on short pages and after the content on longer pages.

The dashboard and its personal draft Server Action retain independent verified-seller guards. Admins visiting `/dashboard` are redirected to `/admin`. PP-003 also uses the seller shell for explicitly authorised shared workspaces, with an independent verified-account check in the shell and workspace checks on each page, action and API.

For a keyboard check on mobile, focus **Open seller menu**, press Enter, then Escape or use **Close seller menu**: focus returns to the trigger. Selecting a dashboard link closes the Sheet and focuses its destination. The PP-001 regression in `tests/resources.test.ts` checks that a title-only draft defaults to `draft`, persists on a fresh list read, stays hidden from another seller and remains inaccessible through seller operations to an admin.

## PP-002: personal workspace ownership and migration

`prisma/migrations/20261201113000_personal_workspaces/migration.sql` adds one personal `Workspace` per existing seller and per historical resource owner, including users whose current platform role is admin. New verified sellers receive their workspace on first resource use. The unique `workspaces.owner_id` key permits at most one personal workspace per owner. Historical admin-owned workspaces preserve their records and never grant seller access; the existing session, page and repository role checks still apply.

Each Listing, Shop, Order and MarketplaceConnection now has a required `workspace_id`. Legacy `owner_id` columns remain, with composite foreign keys proving that each resource's workspace belongs to that owner. Orders and marketplace connections reference shops/listings through same-workspace foreign keys. Orders without a listing retain `listing_id = NULL`. The migration updates only the added workspace assignments; it preserves existing IDs, timestamps, titles, statuses, external shop IDs and relationships. Public ShopEnquiry records and enquiry rate limits remain separate.

The migration runs in one PostgreSQL transaction and locks the user and resource tables against writes while it backfills and validates every assignment, before enabling required columns and relationships. Backfill inserts use `ON CONFLICT (owner_id) DO NOTHING`; only missing workspace IDs are assigned. An existing conflicting assignment aborts the transaction instead of moving a record. The full SQL is safe to replay, and subsequent Prisma deploys skip the already-applied migration.

This release needs a maintenance window; the usual rolling pre-deploy sequence is insufficient because the old application cannot supply the new required column:

1. Build the workspace-aware version and take the release database backup through your normal operator process.
2. Stop and drain **all** old application replicas and other writers, including background jobs. Keep them stopped throughout migration and verification.
3. Run `npm run db:migrate:deploy` from the new release with the intended environment's configuration. This applies the new migration through Prisma; do not use `db push`, reset, edit applied migrations or delete any volume.
4. Start only the new workspace-aware application, then verify seller login, an existing draft and a newly created draft after refresh. Do not restart a pre-PP-002 binary against this schema.

If migration fails, keep writers stopped, inspect the failure and verify that the transaction rolled back. Fix the cause before retrying. If Prisma has recorded a failed attempt, an operator can reconcile that failed history with `npx prisma migrate resolve --config prisma7.config.ts --rolled-back 20261201113000_personal_workspaces`, then rerun `npm run db:migrate:deploy`. Marking history rolled back does not itself undo SQL; verify database state first. See [Prisma's failed migration recovery](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/patching-and-hotfixing#failed-migration). No Railway or production migration is performed by development checks.

To confirm your existing local draft survives:

1. Before migrating, note its title and ID from your local database client, or from `/api/seller/listings` while the old application version is still running.
2. Stop `npm run dev` and any other local writers. Keep the existing PostgreSQL volume. Run `npm run db:up`, then `npm run db:migrate` to apply the checked-in migrations to the validated local database.
3. Start `npm run dev`, sign in as the same verified seller, and open `/dashboard`. The draft should still appear under **Your listings**. Confirm `/api/seller/listings` returns its original ID, title and status.
4. Create a new title-only draft and refresh the page. Both drafts should remain. In a trusted local SQL client, substitute your original and new listing IDs in this read-only query; both rows should show the same workspace and a matching owner:

   ```sql
   SELECT l.id, l.title, l.status, l.created_at, l.updated_at,
          l.owner_id, l.workspace_id, w.owner_id AS workspace_owner_id
   FROM listings AS l
   JOIN workspaces AS w ON w.id = l.workspace_id
   WHERE l.id IN ('ORIGINAL_DRAFT_ID', 'NEW_DRAFT_ID');
   ```

`tests/workspace-migration.test.ts` builds the genuine pre-migration schema in disposable PostgreSQL, seeds legacy records and checks exact before/after values, including microsecond timestamps. It replays the migration, checks atomic failure/retry, verifies cross-workspace database constraints, historical admin denial, migrated/new draft visibility and concurrent first reads/creates. `tests/seller-api.integration.test.ts` exercises the real seller route handlers and verified sessions, including all CRUD response contracts, forged ownership, cross-seller access, null listing links and concurrent provisioning. Its test-only Node loader selects Next's real server navigation entry point; it does not mock authentication or authorization. The existing PP-001 header, navigation and footer are retained.

## PP-003: invite and revoke scoped access

Seller and Admin remain platform roles. A workspace's Owner is its existing PP-002 owner; Operator and Reviewer are explicit memberships in that workspace. Platform Admin alone grants no workspace access. A verified admin may accept an explicit draft membership, without gaining the personal seller API or people management.

| Workspace role | Allowed operations |
| --- | --- |
| Owner | Existing personal workspace operations; invite, resend, cancel and revoke; cannot remove the owner. |
| Operator | View, create and edit draft titles in the invited workspace. |
| Reviewer | View drafts in the invited workspace. |

Delegated operations exclude non-draft listings, publication, deletion, spending, refunds, shop credentials, buyers and orders. A shared draft retains the workspace owner's `owner_id`, regardless of who creates it. `/dashboard`, its create action and every `/api/seller/*` endpoint remain personal; selecting a shared workspace never changes their write destination. The workspace picker provides explicit links to `/workspaces/{workspaceId}` and back to the personal dashboard. The active workspace name appears above every draft form.

**Settings → People and permissions** (`/settings/people`) shows the owner's workspace, owner, active members and invitation states. Only the owner can read the member list or manage access. Invitation links use 32 random bytes, a seven-day expiry and a stored SHA-256 hash. Email uses the existing Resend sender and configuration; no new environment variables are required. A delivery failure remains visible with a Resend retry action. Resending rotates the hash and invalidates the previous link. Cancelled and consumed links cannot grant access again.

`/invitations/{token}` displays the intended email, workspace and role without granting access. Signup, verification, sign-in and Google callbacks preserve only a strictly validated local invitation return path. The recipient must explicitly accept with a currently verified matching email. Acceptance consumes the link, inserts one unique workspace membership and appends an audit event in one transaction. Concurrent clicks produce one membership. No raw tokens are stored in the database, audit records or application logs, or returned in the owner's API responses. Invitation pages disable indexing and referrers; configure any external request/analytics logging to redact invitation paths and auth return URLs as well.

Every protected operation rechecks the current account and membership. Scoped draft reads/writes and access changes acquire the same workspace row lock, so a save after completed revocation cannot use a previously checked grant. An already-open page can still display previously received content; its next server read or save is denied. Personal workspaces and other memberships are preserved. There is no existing delegated queue/job to extend; no queue infrastructure is added. Invite, resend, acceptance, cancellation and revocation record actor, workspace, target and timestamp in `workspace_access_audits`; the audit UI is deferred.

The explicit JSON APIs are `/api/workspaces/{workspaceId}/listings` (`GET`, `POST`), `/listings/{id}` (`GET`, `PATCH`), `/people` (`GET`, `POST` with `{email, role}`), `/people/{invitationId}` (`PATCH` with `{action: "resend" | "cancel"}`), `/people/{userId}` (`DELETE` to revoke), and `/api/workspace-invitations/accept` (`POST` with `{token}`). All mutations require a same-origin request. Draft payloads accept only `{title}`. Responses use `private, no-store`; all handlers and Server Actions independently resolve the session.

Migration `20261201143000_scoped_workspace_access` adds workspace names, memberships, invitations and access audit tables. It backfills existing names from the owner, preserves all PP-002 resource assignments and applies role, invitation consumption and unique membership constraints. Apply it with Prisma migration history, never `db push` or reset:

1. For the existing local database, stop the dev server, run `npm run db:up`, then `npm run db:migrate`. Retain the existing volume and data.
2. Build/start the updated application with `npm run dev`, or `npm run build` followed by `npm start`.
3. In a release environment, use the existing reviewed `npm run db:migrate:deploy` process before starting this version. A database still missing PP-002 must first follow its maintenance procedure above. Development verification never migrates Railway or production.

Two-profile local walkthrough (requires the existing working Resend sender and two email accounts you control):

1. In browser profile A, sign in as the verified owner. Open **Settings → People and permissions**, note the workspace name and invite profile B's email as Operator.
2. In profile B, open the email link. Sign up if necessary, verify the same email and return to the invitation. Confirm no access is granted before choosing **Accept invitation**.
3. Create a shared draft. In profile A, open workspace drafts or refresh `/dashboard`; the same draft appears. In profile B, use the personal workspace link and create a separate personal draft; return to the shared workspace through the picker.
4. Keep profile B signed in with a shared edit form open. Revoke that member in profile A, then change and save the open form in B. Saving fails; refresh in A to confirm the draft is unchanged. Reloading the shared URL in B also denies access, while B's personal dashboard still works.
5. In A, invite the same email again as Reviewer. In B, open the new link and explicitly accept. The shared draft is readable with no edit form. A direct `PATCH` to its scoped API using B's session is denied with 403. A previously consumed invitation cannot restore the revoked Operator grant.
6. Use Resend/Cancel on a pending invitation and check that the previous/cancelled link fails. A simulated delivery failure and the remaining identity/expiry/concurrency cases are covered by the automated local tests.

`tests/workspace-access.integration.test.ts` uses disposable embedded PostgreSQL, actual Better Auth signup/verification sessions and actual route handlers. Auth and invitation emails are captured in memory, with no external sends. It verifies owner refresh visibility, Reviewer direct-write denial, wrong-email/unverified/expired/cancelled/replaced/used links, concurrent acceptance, email failure/retry, owner protection, admin and seller isolation, and revocation using the same signed-in Operator cookie and retained form data. It also proves the unchanged draft timestamp/title and retained personal/other workspace access. `tests/auth-return.test.ts` covers the return-path whitelist; the PP-002 migration regression continues to check the full migration history and unchanged legacy data. These tests exercise HTTP handlers and services; the two-profile browser walkthrough is a manual check.

Next development logging excludes invitation paths, auth callbacks and invitation return URLs, and disables Server Function argument logging. `tests/invitation-logging.test.ts` checks the installed Next URL matcher against these routes. External proxy/access logging must use equivalent redaction.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema | `prisma/schema.prisma`, `prisma/migrations/20261201143000_scoped_workspace_access/migration.sql` |
| Workspace services | `lib/workspaces/access.ts`, `drafts.ts`, `invitations.ts`, `http.ts`, `pages.ts`, `runtime.ts`; `lib/data/workspaces.ts` |
| Auth return | `lib/auth/return-to.ts`, `components/auth/auth-forms.tsx`, `components/auth/accept-invitation-form.tsx` |
| Pages/actions | `app/(public)/invitations/[token]/{page.tsx,actions.ts}`, `app/(seller)/settings/people/{page.tsx,actions.ts}`, `app/(seller)/workspaces/[workspaceId]/{page.tsx,actions.ts}`, `app/(seller)/layout.tsx`, `app/(seller)/dashboard/page.tsx` |
| APIs | `app/api/workspace-invitations/accept/route.ts`, `app/api/workspaces/[workspaceId]/listings/route.ts`, `listings/[id]/route.ts`, `people/route.ts`, `people/[id]/route.ts` |
| Seller UI | `components/seller/people-form.tsx`, `workspace-draft-form.tsx`, `workspace-picker.tsx`, `seller-header.tsx`, `seller-navigation.tsx` |
| Framework/docs | `components/public-header.tsx` (dynamic-path Suspense), `next.config.ts` (token-safe logs), `README.md` |
| Tests | `tests/workspace-access.integration.test.ts`, `auth-return.test.ts`, `invitation-logging.test.ts`, `workspace-migration.test.ts` |

## PP-004: work queue and checklist records

**Work → My work** opens `/workspaces/{workspaceId}/work`; an individual task lives at `/workspaces/{workspaceId}/work/{taskId}`. `/work` is a guarded convenience redirect to the seller's personal queue, or an explicitly granted Operator workspace for an admin. The workspace picker on a queue stays in Work when switching between authorised workspaces. Personal seller endpoints keep their existing destinations.

Tasks are created only when someone submits the checklist form. The picker offers **01.07 Collect existing business assets**, **04.08 Record ongoing account obligations**, and **16.03 Run multi-client work queues**. Each task stores its checklist source, title, expected evidence, evidence requirement, optional calendar due date, status, creating actor, optional assignee and a composite workspace/draft reference. The workspace owner, creating actor and assignee are separate facts. The server permits an assignee only if they are the verified workspace owner or a currently authorised verified Operator; a task may remain unassigned.

Explicit `tasks:read` and `tasks:manage` permissions belong to Owners and Operators. Reviewers retain draft access and gain no task or evidence access. The same fresh account/membership checks and workspace lock used for PP-003 protect every task page, Server Action and API. Revoking a member preserves their task assignments, historical actions and completion evidence. Outstanding tasks assigned to someone who can no longer perform them are marked **needs reassignment** and included in **Unassigned**. Another eligible person can reassign them without rewriting the previous actor records.

The queue provides All work, Assigned to me, Unassigned, Overdue and Waiting on client views. Optional `view`, `assignee`, `status`, `dueFrom` and `dueTo` URL parameters survive refresh, Back, task navigation and the return from a related draft. Filters combine; date ranges include both endpoints. Empty queues and filters with no matches have distinct messages. Due dates use PostgreSQL `DATE` and the Europe/London calendar: a task due today becomes overdue only on the following day; completed and undated tasks are excluded. Tasks in this story relate to draft listings, which have no real shop association, so no shop filter is offered.

Statuses are Open, In progress, Waiting on client, Blocked and Completed. Waiting or blocked work requires a next action/question. Completion uses a dedicated evidence operation, rather than a generic status write. The task's expected evidence appears before the completion form. Required evidence cannot be blank; lightweight notes can identify the received asset or reference an existing file. Completion stores the authenticated actor/name, server timestamp and evidence in the same transaction as the completed state. Repeated or concurrent completion requests return the original completion unchanged. Reopening retains every evidence record; optimistic versions reject stale edits and old completion retries after reopening.

An exact draft page at `/workspaces/{workspaceId}/listings/{listingId}` supports the complete task → draft → task → filtered queue journey. Owners/Operators can edit that draft; Reviewers can still read it. A draft that later becomes a non-draft record is shown as unavailable in tasks, without exposing its new title/status or granting broader listing access.

The JSON API exposes `/api/workspaces/{workspaceId}/tasks` (`GET` filtered list, `POST` creation), `/tasks/options` (`GET` scoped drafts and eligible assignee names), `/tasks/{id}` (`GET`, `PATCH`), `/tasks/{id}/complete` (`POST`) and `/tasks/{id}/reopen` (`POST`). Writes require a same-origin session. Creation accepts `{checklistSourceId, title, expectedEvidence, evidenceRequired, listingId, assigneeId, dueDate}`; omitted assignee/date remain null. Updates require `{version, ...editableFields}`; completion accepts `{version, evidence}` and reopening `{version}`. Collection responses contain `{tasks, totalCount, filteredCount}`, single-task responses `{task}`. Strict whitelists reject submitted ownership, actor, completion timestamp and other unsupported fields. Options expose eligible names and IDs, not member email addresses. Protected responses are uncached.

Migration `20261201170000_workspace_checklist_tasks` adds `workspace_tasks`, `workspace_task_completions` and `workspace_task_events`, together with status/source constraints, a same-workspace draft foreign key, and one completion record per task version. It does not seed tasks or change existing workspace/resource ownership. For local use, stop the dev server, run `npm run db:up`, then `npm run db:migrate`, and restart. Releases use the existing `npm run db:migrate:deploy` process before starting the updated app. No new environment settings are required.

Owner/Operator walkthrough using two browser profiles:

1. In the owner profile, create a draft and invite/accept an Operator in the second profile using People and permissions. Open the owner's workspace, then **Work → My work**.
2. Select **01.07**, the exact draft, a due date and expected evidence such as “Master artwork filename, version and storage location”. Leave the assignee blank and create the task. Return to **Unassigned** and open it.
3. Assign the task to the Operator and save. In the Operator profile, open that shared workspace's My work and select **Assigned to me**. Change the task to **Waiting on client**, enter what is needed next and save.
4. Select **Waiting on client**, optionally add assignee/date filters, and refresh. Open the task, follow its draft link, then **Return to task** and **Back to My work**; the selected view/filters are retained.
5. Try completing with no required evidence; the form/server rejects it. Enter a note naming the artwork received or an existing file reference, then complete. Refresh to check the evidence, actor and timestamp. Reopen to see that the previous completion evidence remains.
6. Leave an outstanding task form open in the Operator profile. Revoke the Operator from the owner profile and attempt to save the old form. Saving fails, the task stays unchanged, and the owner sees its outstanding assignment in **Unassigned** for reassignment. The Operator's personal workspace continues working.

`tests/workspace-tasks.integration.test.ts` uses disposable embedded PostgreSQL, real verified Better Auth sessions and actual API handlers. It covers the journey, assignment/record validation, evidence requirements, immutable duplicate/concurrent completion, reopening history, London overdue boundaries, role/workspace isolation, same-origin writes and signed-in revocation. `tests/task-policy.test.ts` covers London midnight/DST, due-today/completed exclusions and safe filtered return links. Test emails stay in memory. File uploads, approval decisions, notifications and background jobs are deferred.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema/permissions | `prisma/schema.prisma`, `prisma/migrations/20261201170000_workspace_checklist_tasks/migration.sql`, `lib/workspaces/access.ts` |
| Task services/policy | `lib/workspaces/tasks.ts`, `task-policy.ts`, `work-links.ts` |
| Pages/actions | `app/(seller)/work/page.tsx`; `app/(seller)/workspaces/[workspaceId]/work/{page.tsx,actions.ts}`; `work/[taskId]/page.tsx`; `listings/[listingId]/page.tsx`; workspace `page.tsx`, `actions.ts`; `app/(seller)/dashboard/page.tsx` |
| APIs | `app/api/workspaces/[workspaceId]/tasks/route.ts`, `options/route.ts`, `[id]/route.ts`, `[id]/complete/route.ts`, `[id]/reopen/route.ts` |
| UI/navigation | `components/seller/task-forms.tsx`, `work-filters.tsx`, `workspace-picker.tsx`, `seller-header.tsx`, `seller-navigation.tsx` |
| Verification/docs | `tests/workspace-tasks.integration.test.ts`, `tests/task-policy.test.ts`, `README.md` |

## PP-005: versioned listing-title decisions

An Owner or Operator opens an exact workspace draft and chooses **Request approval**. The request records the authenticated requester, named approver, required calendar due date, change summary and the submitted title revision. Title wording is captured in immutable revision/request snapshots; a review screen continues to show that submitted wording after the live draft changes. Previous wording is shown when recorded.

**Work → Approvals** uses `/workspaces/{workspaceId}/approvals` and `/approvals/{requestId}`. It provides Awaiting my decision, Decision history and All requests. Owners and Operators may inspect their workspace's request history. A Reviewer can inspect only requests explicitly assigned to that person by the workspace owner and only while their current Reviewer membership remains valid. The request screen identifies its draft, revision, requester, approver, due date, summary and decision history.

The workspace owner is the default merchant approver. An Operator cannot authorise themselves, another Operator, an unrelated person or a Reviewer to decide. The owner may explicitly select an active verified Reviewer when creating a request, or use **Authorise this approver** on a pending request. That authority belongs only to the named person, workspace, request, listing-title action and submitted revision. Replacing the approver removes the previous person's authority. Current membership, verification, bans and workspace role are checked again when reading or deciding. There are no standing grants or automatic decisions: every approval requires an explicit action. Platform Admin alone supplies no authority.

**Approve this version** accepts an optional note; **Request changes** requires a reason. The server saves actor/name, time, revision, decision and reason atomically with the linked work-item changes and an in-app owner update. Matching decision retries preserve the original outcome, attribution, note and timestamp; competing outcomes yield one terminal result. The owner sees updates in My work and Approvals. This workflow records consent to title wording and makes no marketplace call or publication action.

Each request has one linked PP-004 work item. A repeated submission of the same pending revision returns that original request/task without changing its approver, due date or summary. Approval work items link to the review screen and cannot be completed, reopened or edited through ordinary task actions. An ordinary checklist completion never changes an approval. Approved or superseded reviews close their linked work; requested changes give the requester a clear correction/resubmission action pointing to the draft. Resubmitting a revised title resolves the earlier correction work while retaining its original decision history.

Every supported listing-title write is covered: the shared draft form and scoped API use `lib/workspaces/drafts.ts`; personal seller API writes use `lib/data/resources.ts`; dashboard creation uses the same personal repository. Both repositories acquire the approval workspace lock and call the same revision helpers. A changed title increments its revision and supersedes pending review/task state in the same transaction. An unchanged title retains its revision and approval. A later edit to an approved title preserves that historical decision and gives the new revision **Needs review**. A stale decision cannot approve a newer title. Leaving draft status also supersedes pending review. A terminal request cannot be resubmitted for identical wording/revision; revise and save a new title first.

The JSON API exposes `/api/workspaces/{workspaceId}/listings/{id}/approvals` (`GET` request options, `POST` with `{titleVersion, approverId, dueDate, changeSummary}`), `/approvals?view=mine|history|all` (`GET`), `/approvals/{id}` (`GET`), `/approvals/{id}/decision` (`POST` with `{titleVersion, decision, reason}`), `/approvals/{id}/approver` (`PATCH` with `{approverId}`), and `/notifications` (`GET`, owner only). Mutation handlers require a same-origin verified session; Server Actions independently authenticate and authorise as well. Single-request responses contain `{request}`, lists `{requests}`, and owner notifications `{notifications}`. Unsupported submitted actor, snapshot, status and timestamp fields are rejected.

Migration `20261201190000_listing_title_approvals` is additive: it introduces listing-title revisions, approval requests/events and owner notifications, and marks linked approval work separately from ordinary checklists. It captures the current wording of existing listings as revision 1 without replacing existing IDs, titles, ownership or operational timestamps. Apply it with Prisma: stop local dev, run `npm run db:up`, then `npm run db:migrate`, and restart. Deployment uses `npm run db:migrate:deploy` before the updated application starts. No new environment settings or external notification provider is required.

Two-profile walkthrough:

1. Sign in as the owner in profile A and an accepted Operator in profile B. In the shared workspace, B creates **T-Rex nursery print**, opens that exact draft and requests approval from the owner with a due date and summary.
2. A opens **Work → Approvals → Awaiting my decision**, inspects the submitted wording and chooses **Request changes** with a correction reason such as “Use wall art rather than print”. Check the owner update and B's linked work item.
3. B follows the correction link, changes the title to **T-Rex nursery wall art**, saves and requests approval of the new revision. A inspects previous/proposed wording and chooses **Approve this version**, optionally adding a note.
4. Refresh Decision history to see both submitted versions, the correction reason and final approval. Save the approved title unchanged and confirm approval remains. Change its wording again and confirm the new revision needs review while the earlier approval remains historical.
5. Keep a pending review open in A, edit that draft in B and try the stale decision in A; it fails. Automated tests additionally cover duplicate/conflicting decisions, all supported writer paths, explicit Reviewer authority, revocation and cross-workspace isolation.

`tests/workspace-approvals.integration.test.ts` uses disposable PostgreSQL and real verified sessions/API handlers for the complete T-Rex correction/approval journey, immutable snapshots, linked tasks, owner updates, concurrency, unchanged saves, stale tabs, revoked access and workspace isolation. Test email is captured locally. The browser walkthrough is manual; production HTTP verification can submit the same rendered Server Action forms without external sends.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema/policy | `prisma/schema.prisma`, the PP-005 migration, `lib/workspaces/access.ts`, `approval-policy.ts` |
| Services/writers | `lib/workspaces/approvals.ts`, `drafts.ts`, `tasks.ts`, `lib/data/resources.ts` |
| Pages/actions | `app/(seller)/approvals/page.tsx`, `app/(seller)/workspaces/[workspaceId]/approvals/{page.tsx,actions.ts}`, `approvals/[requestId]/page.tsx`, existing workspace/draft/work pages and workspace draft action |
| APIs | `app/api/workspaces/[workspaceId]/approvals/route.ts`, `[id]/route.ts`, `[id]/decision/route.ts`, `[id]/approver/route.ts`, `listings/[id]/approvals/route.ts`, `notifications/route.ts` |
| UI/navigation | `components/seller/approval-forms.tsx`, `approval-draft-panel.tsx`, `approval-notifications.tsx`, `seller-navigation.tsx`, `seller-header.tsx`, `workspace-picker.tsx` |
| Verification/docs | `tests/workspace-approvals.integration.test.ts`, `README.md` |

## PP-006: first visit and returning Home

`/dashboard` remains the verified seller's personal entry point. `/workspaces/{workspaceId}` is explicit workspace Home. Both render the same branded Home component inside the existing seller header/footer, navigation, mobile Sheet and sign-out. The active workspace is named above the workspace picker. Navigation to Home, listings, draft creation, My work and Approvals now keeps the explicit shared context; task, approval and exact draft screens provide **Return to Home**. Existing `#your-listings` and `#create-draft` destinations remain available where permitted.

An empty personal workspace offers **Start a draft** and **Set up my shop**. The first focuses the existing title-only draft form. The second opens the small owner-only local shop step at `/workspaces/{workspaceId}/shops/setup`: saving a name uses the existing `Shop` model and returns to personal Home, where that saved name appears. A local shop name does not authorise a marketplace; the screen states that authorisation is a later step. Either starting point works first. Empty/returning state is computed from current permitted database records, without a first-visit flag.

**Needs your attention** appears before Workspace summary. It combines current, actionable approvals awaiting this person with outstanding tasks assigned to them. Due dates sort ascending, so overdue work precedes the nearest future date; undated work follows dated work. Same-date ties put approvals first, then sort by stable ID. The Europe/London calendar determines the overdue label, and a task due today is still current. Pending approval work items are deduplicated: the named authorised approver sees one direct approval action, rather than a second task action. A custodial task assigned to someone else links to the request for inspection, without granting them a decision. Requested-change work remains an assigned correction task. Completed, superseded and already-decided review actions are excluded.

When there is no attention item, Home offers the most recently edited accessible draft, or **Start a draft** for someone permitted to create one. Recent drafts sort by `updatedAt` descending and ID ascending, with six preview rows. Shops show at most five rows; attention shows at most eight. Database aggregate counts remain exact regardless of these limits. Owners receive all owned listing, shop, order and connection counts; Operators and Reviewers receive draft-only listing counts. Owner/Operator task totals respect their existing task permission. The approvals count is this person's actionable pending decisions. Reviewer responses contain no task/order/shop/connection totals or launch-task metadata; owner-only shop setup and restricted navigation actions are hidden.

There was no earlier launch milestone field. Migration `20261201210000_workspace_launch_milestones` adds an optional, explicit link from a workspace to a task. An owner can select or clear an actual task from **Set launch milestone** on Home. The same-workspace composite foreign key prevents selecting another workspace's task. Current task status is shown beside the next action; a completed designated milestone remains recorded as completed. Without an explicit selection, Home says **No launch milestone set**. Nothing infers a milestone from task titles, dates or unrelated due work. The selection stores the authenticated owner and server timestamp. Reviewers do not receive the designation or its task details.

`lib/workspaces/home.ts` queries aggregate counts and bounded previews under the existing fresh account/membership guard and workspace lock. Actionable approval queries check the current named actor, explicit Reviewer authority, pending state, draft state and exact title/version. Every destination rechecks its own grant, so revocation also denies the next Home or deep-link request. Personal draft and seller API writes retain their established personal workspace scope.

The new explicit APIs are `/api/workspaces/{workspaceId}/home` (`GET`), `/milestone` (`GET` owner options, `PATCH` with `{taskId}` or `{taskId:null}` to clear), and `/shops` (`GET` owner preview, `POST` with `{name}` to save a local shop). Writes require a same-origin verified session and independently enforce owner permission. Responses are private and uncached. Unsupported ownership, role and credential fields are rejected.

Apply the new migration locally by stopping the dev server, running `npm run db:up`, then `npm run db:migrate`, and restarting. No existing records are reassigned and no milestone is seeded. For a release, use the existing `npm run db:migrate:deploy` process before starting the updated application. No environment variables or marketplace credentials are added.

First-time seller walkthrough:

1. Sign in as a new verified seller and open `/dashboard`. Confirm both starting buttons and **No launch milestone set**.
2. Choose **Start a draft**, enter a title and save. Refresh Home and reopen that exact draft from Your listings.
3. Choose **Set up my shop**, save a local shop name and confirm it on the returned Home after refresh. A second fresh seller can start with shop setup instead, then create a draft.

Returning/managed workspace walkthrough:

Use separate browser profiles for a verified owner and their invited Operator, keeping both signed in.

1. Give an Operator a task in each of two workspaces, including an overdue task in the first. Open the first shared Home and check Needs your attention, due order and active workspace name. Open the task and use **Return to Home**.
2. In the owner profile, create or select a launch task under **Set launch milestone**. Open the same client Home as the Operator and confirm that exact milestone appears, independently of unrelated due tasks.
3. Request owner approval for a T-Rex draft. Open owner Home and check there is one approval action for the linked request/work item. Follow it, request changes with a reason, then return Home; that decision leaves the owner's attention list. The Operator sees their correction work instead.
4. Switch workspaces and confirm the name, actions, recent drafts, milestone and totals all change to that workspace. A Reviewer sees only permitted drafts and explicitly assigned decisions. A revoked member's next Home/deep-link request is denied.

`tests/workspace-home.integration.test.ts` uses disposable PostgreSQL and real verified sessions to prove empty setup, fresh draft/shop persistence, 105 accessible listings with a six-row preview, exact shop/task counts, date/tie ordering, eight attention rows versus the full action count, approval deduplication, explicit milestones, workspace isolation, Reviewer redaction and revoked access. It also migrates genuine PP-005 data, verifies preservation and checks the migrated database against Prisma to catch unexpected extra migration prompts.

Verification on 1 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (113 passed) and `npm run build` passed. A separate production-server walkthrough using disposable data also exercised native shop/milestone/approval forms, both starting orders, owner/Operator/Reviewer views, 105-listing totals and revocation. Real Chrome checks passed keyboard draft/shop saves and refresh, mobile menu focus, workspace switching, all three detail-page Home returns, Reviewer navigation and sign-out. Empty, populated, Operator and Reviewer Home had no horizontal overflow at 360px; the 1280px desktop shell also passed. No browser console or hydration errors occurred. All temporary servers/databases were stopped; the development database was not reset or used for these checks.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema/data | `prisma/schema.prisma`, `prisma/migrations/20261201210000_workspace_launch_milestones/migration.sql`, `lib/workspaces/home.ts`, `shops.ts`, `home-links.ts` |
| Home/setup UI | `components/seller/workspace-home.tsx`, `milestone-form.tsx`, `shop-setup-form.tsx`, `app/(seller)/dashboard/page.tsx`, `app/(seller)/workspaces/[workspaceId]/page.tsx`, `home-actions.ts`, `shops/setup/{page.tsx,actions.ts}` |
| API | `app/api/workspaces/[workspaceId]/home/route.ts`, `milestone/route.ts`, `shops/route.ts` |
| Navigation/returns | `app/(seller)/layout.tsx`, `components/seller/seller-header.tsx`, `seller-navigation.tsx`, `workspace-picker.tsx`, task/approval/exact draft detail pages |
| Verification/docs | `tests/workspace-home.integration.test.ts`, `README.md` |

## PP-007: qualify a managed-service enquiry

The existing public **Tell us about your shop** form and its validation, rate limiting and original submissions remain intact. Authorised intake staff open **Service desk → Enquiries** at `/service/enquiries`. The queue includes older enquiries, assignment, status and the original date received, with status filters and 25 rows per page. Opening an enquiry shows its original answers separately from append-only internal notes.

Intake is an explicit named account permission. Seller registration, platform Admin and workspace membership do not grant it. To grant it locally:

1. Register the coordinator account normally and verify its email.
2. Sign in as that coordinator and obtain its user ID from `/api/auth/get-session`.
3. In a local operator terminal configured for the intended local database, run:

   ```bash
   npm run intake:grant -- --user-id CHOSEN_USER_ID --email coordinator@example.test
   ```

   Both the ID and verified email must match the existing account. The command grants only intake permission and records a grant audit; it does not change platform or workspace roles.
4. Refresh the signed-in page. The coordinator now has a **Service desk** navigation entry. An explicitly granted Admin has the same entry from Admin home.

To revoke that permission, use `npm run intake:revoke -- --user-id CHOSEN_USER_ID --email coordinator@example.test`. Pages, APIs and Server Actions recheck the current grant, including an already-open enquiry form. The grant and its history are separate from Better Auth platform roles. No browser endpoint lets users grant themselves intake access.

The workflow is **New → In qualification → Proposal sent → Accepted**, or **Closed** before acceptance. Assignments must name an active, verified intake coordinator, or remain unassigned. Start qualification, add internal notes and prepare proposal wording with the named merchant owner's name and email. Send the commercial proposal through the agreed channel, then choose **Record proposal as sent**. That records the coordinator and time and freezes the proposal; this action does not send an email. Recording acceptance requires nonempty evidence of the merchant's explicit acceptance, such as their words or a written acceptance reference. The acceptance is tied to the frozen proposal and records the coordinator and server timestamp. Closing requires a reason and creates no engagement.

After acceptance, **Create engagement and invite merchant** creates one engagement linked to that enquiry and proposal. The invitation uses the existing Resend delivery pattern and the shared PP-003 random-token/hash primitives. Only the hash is stored; invitation links expire in seven days. A repeat or concurrent conversion returns the existing engagement. Failed delivery remains visible with **Resend invitation**; resending keeps the engagement and replaces the previous link. A delivery result cannot overwrite the status for a newer link.

The named merchant opens `/service-invitations/{token}`, signs in or signs up with that exact email, verifies it and explicitly chooses **Accept and link my workspace**, or **Accept and create my workspace** for a new account. Authentication preserves the exact safe invitation return path. The screen displays their existing personal workspace, or explains that acceptance will create it if necessary. A supplied workspace must be owned by the currently authenticated merchant; an email match never selects a workspace. Redemption records a separate event and links the engagement to that owned workspace. It creates no staff membership or draft/order/file grant. Intake staff see that a workspace was linked, with no link into private seller records.

The service desk uses enquiry row locks, version checks, unique engagement/invitation constraints and conditional token consumption to protect against stale forms, double-clicks and concurrent conversion/redemption. Events retain the actor and timestamp independently of later role changes. Token URLs, authentication callbacks and Server Action arguments are excluded from development logs. The public invitation displays only the intended recipient and proposal, never internal qualification notes.

Migration `20261201230000_service_desk_intake` is additive. Existing `ShopEnquiry` answers and timestamps are unchanged; a missing workflow is displayed as New and is created only on a staff mutation. New tables store intake grants/audits, workflow, notes/events, proposal acceptance, engagements and invitations. Apply it with the dev server stopped: `npm run db:up`, then `npm run db:migrate`, then restart. Releases use `npm run db:migrate:deploy` before starting the updated app. Existing Resend configuration is reused; no new secret or marketplace credential is needed.

Coordinator and merchant walkthrough:

1. Use separate browser profiles. As the merchant, submit **Tell us about your shop** on the public site. As the explicitly granted coordinator, open `/service/enquiries` and find that submission or an older enquiry.
2. Open it, assign a coordinator, choose **Start qualification**, and add an internal note. Prepare a proposal and confirm the intended merchant owner's name/email.
3. Send the proposal outside the app and choose **Record proposal as sent**. After the merchant explicitly accepts, record their acceptance evidence. Confirm the history shows the coordinator and time separately from the original submission.
4. Choose **Create engagement and invite merchant**. If email delivery fails, use **Resend invitation**. Refresh or repeat conversion and confirm there is still one engagement.
5. In the merchant profile, open the email link. Sign up and verify if needed, return to the invitation, then explicitly accept and link the displayed personal workspace. The merchant returns to their own Home.
6. Refresh the coordinator's enquiry. Proposal acceptance and invitation redemption appear as distinct events; the engagement is linked. A direct attempt to open the merchant's private workspace is denied without a separate owner-authorised workspace grant.
7. On another enquiry, record a closing reason and verify that no engagement or invitation appears.

`tests/service-enquiries.integration.test.ts` uses disposable PostgreSQL, real public/private route handlers, verified sessions and captured emails. It covers the complete intake journey, separate intake permission, frozen proposal and acceptance evidence, closure without engagement, concurrent conversion/redemption, races with personal workspace provisioning, delivery failure/replacement and late provider results, wrong/unverified/expired/used invitations, revoked coordinator sessions and private merchant workspace isolation. A separate test migrates a genuine older enquiry, preserves its original text and microsecond timestamp, and checks that Prisma reports no schema drift.

Verification on 1 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**128 passed**) and `npm run build` passed. The PP-007 integration file passed all 14 checks, including legacy migration preservation and a clean Prisma schema diff. All database verification used disposable local clusters; the development database was not reset or migrated by these checks.

The real Chrome walkthrough passed 18 checks with separate coordinator/merchant browser contexts and a localhost Resend capture server. It exercised the existing public form, staff keyboard actions, stale-note value retention, conversion, merchant signup/verification/explicit redemption and revocation of an already-open staff form. All four tested 360px screens had no horizontal overflow and there were no browser runtime or hydration errors. No external emails were sent; raw captured mail stayed in memory and all temporary browser, mail, application and database processes were cleaned up.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema and permissions | `prisma/schema.prisma`, `prisma/migrations/20261201230000_service_desk_intake/migration.sql`, `lib/service-desk/access.ts`, `scripts/intake-access.mjs`, `package.json` |
| Workflow and delivery | `lib/service-desk/service.ts`, `runtime.ts`, `http.ts`, `commands.ts`, `pages.ts`, `lib/invitations/tokens.ts`, `lib/workspaces/invitations.ts` |
| Staff UI/API | `app/(service)/service/layout.tsx`, `enquiries/page.tsx`, `enquiries/[id]/page.tsx`, `enquiries/actions.ts`, `components/service-desk/*`, `app/api/service/enquiries/route.ts`, `[id]/route.ts` |
| Merchant invitation | `app/(public)/service-invitations/[token]/{page.tsx,actions.ts}`, `components/auth/accept-service-invitation-form.tsx`, `app/api/service-invitations/accept/route.ts`, `lib/auth/return-to.ts`, `next.config.ts` |
| Navigation | Seller and Admin layouts, `components/seller/seller-header.tsx`, `seller-navigation.tsx` |
| Verification | `tests/service-enquiries.integration.test.ts`, `tests/auth-return.test.ts`, `tests/invitation-logging.test.ts`, `README.md` |

## PP-008: agree the service plan and limits

**Work → Service plan** opens `/work/service-plan`; each engagement has an exact plan URL at `/work/service-plan/{engagementId}`. Merchant navigation keeps their workspace filter, while representatives open their explicitly assigned engagements. Every plan names the merchant, workspace (or pending workspace redemption), engagement, representative and merchant decision-maker. A self-service seller can continue creating drafts without an engagement or plan.

Representative access is a separate assignment for one engagement. Intake permission, platform Admin, enquiry creation and workspace membership do not grant it. To assign a named verified account locally, use an engagement ID created by PP-007:

```bash
npm run service-plan:assign -- --engagement-id ENGAGEMENT_ID --user-id REPRESENTATIVE_USER_ID --email representative@example.test
```

Both account ID and email must match. The representative must be a different person from the named merchant. Repeating this command is safe; assigning a different representative replaces the old assignment and supersedes their pending offers. Revoke with `npm run service-plan:revoke -- --engagement-id ENGAGEMENT_ID --user-id REPRESENTATIVE_USER_ID --email representative@example.test`. The next request or already-open form rechecks that assignment. Accepted history and the current agreement are retained. Assignment changes are audited and grant no access to the merchant's drafts, orders or files.

The default named merchant decision-maker is the verified seller who explicitly redeemed the PP-007 invitation and linked the workspace they own. A representative may prepare and submit terms before that redemption, but an email match never grants plan access or decision authority. Redeeming the invitation leaves any pending plan unaccepted; plan agreement requires its own explicit decision.

Plans offer **Launch**, **Manage**, **Grow** and **Expand**. Structured terms capture goals, included/excluded work, deliverables, milestones/dates, responsibilities, service hours, response targets, escalation contact, fee amount/currency/basis, listing and per-listing revision allowances, and named publication/spending/refund authorities with spending, advertising and refund limits. Monetary values are canonical decimal strings, never floating-point calculations. A blank limit is **Not agreed**, while `0.00` explicitly records zero. Drafts may remain incomplete; submission requires every term to be present, including explicit zeroes where appropriate.

The representative saves draft terms, then supplies submission evidence and chooses **Submit version N for merchant review**. That freezes the offered terms with the actor and server timestamp. The named merchant inspects the whole version and records acceptance evidence or a correction reason. Repeated submission/decision requests retain one original record; stale or competing decisions fail without changing the agreement. Editing a pending offer creates a new draft version and marks the old offer superseded. An unchanged save keeps its pending review.

**Current agreement** identifies the accepted version in force, separately from the latest working version. Version history reopens exact submitted terms, representative evidence, merchant outcome and timestamps; `?version=N` links to an exact version. A stale review shows which working version is latest. Both parties can raise an out-of-scope request with the proposed work and its effect on fees, allowances and dates. The representative links that request to revised draft terms, submits them and obtains a new merchant decision. The original agreement remains current through drafting, review and requested corrections. Only acceptance of the revision moves the current pointer and resolves its linked change request.

The workflow follows the PP-005 immutable snapshot, evidence, atomic decision and retry patterns, with engagement-scoped records. PP-004 work records remain tied to real listings; commercial plans expose their next actor in the Service plan work view without creating placeholder listings or giving ordinary workspace members access to commercial terms. Plan fields record authority and commercial limits; they do not enable publication, spending, invoicing, charging or refund operations.

Migration `20261202010000_service_plan_agreements` adds representative assignments, plan/version records, submissions, decisions, scope changes and events. It preserves PP-007 enquiries, invitations, engagement identities and workspace links. Composite foreign keys keep versions and linked changes in the same engagement. A database trigger also prevents rewriting submitted terms and terminal versions. With dev stopped, run `npm run db:up`, then `npm run db:migrate`, and restart. Releases run `npm run db:migrate:deploy` before starting the updated app. No new secret or provider configuration is required.

Representative and merchant walkthrough:

1. Start with a PP-007 engagement and two verified accounts in separate browser profiles. Assign the representative explicitly using the command above. The merchant redeems their PP-007 invitation if they have not already done so.
2. As the representative, open **Work → Service plan**, choose that engagement and save an incomplete Launch draft. Confirm blank limits show **Not agreed** and incomplete submission is refused.
3. Complete the terms for three Etsy listings, one revision per listing, a GBP 150.00 one-off fee and an advertising spending limit of `0`. Set the other limits and authorities explicitly, alongside delivery, responsibilities and working arrangements. Save, then submit version 1 with representative evidence.
4. As the merchant, open the plan and request a correction, for example “Specify one revision per listing.” As the representative, revise the wording, save version 2 and submit it. The merchant explicitly accepts version 2 with evidence. Refresh both profiles and reopen versions 1 and 2 to check the correction and exact agreement.
5. As either party, raise an out-of-scope request for a fourth listing, explaining a GBP 25 increase, four listing allowances with one revision each, and two additional working days.
6. As the representative, link that request to a new draft, set four listings and GBP 175.00 with the revised delivery dates, then submit version 3. Before accepting, confirm **Current agreement** still shows version 2 with three listings.
7. As the merchant, accept version 3. Refresh both profiles: version 3 is now current, the change request is resolved, and the three-listing agreement remains available in history.
8. A self-service seller with no plan can still create a title-only draft from personal Home. A representative's plan assignment alone cannot open the merchant's private workspace.

`tests/service-plans.integration.test.ts` passed all 12 checks using disposable PostgreSQL, real PP-007 onboarding and captured invitation emails. Coverage includes exact money and zero/unknown limits, incomplete drafts, separate invitation/plan consent, correction and accepted history, fourth-listing revisions, pending supersession, stale and concurrent decisions, duplicate submission, independent roles, cross-engagement requests, representative revocation and self-service draft creation. The migration test preserves a real PP-007 engagement and checks Prisma schema consistency.

Verification on 1 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**140 passed**) and `npm run build` passed. All database checks used disposable local clusters; the development database was not reset or migrated.

The real Chrome walkthrough passed 20 checks using separate representative and merchant browser contexts. It completed the Launch correction and fourth-listing revision journeys, verified both parties' refreshed history, retained typed evidence on errors, checked representative revocation against an open form, and confirmed no operational listing, task or workspace membership was created. All tested 360px screens and the 1280px desktop view had no horizontal overflow or browser runtime/hydration errors. All temporary browser, application and database resources were cleaned up; no external emails were sent.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema and assignment | `prisma/schema.prisma`, `prisma/migrations/20261202010000_service_plan_agreements/migration.sql`, `scripts/service-plan-access.mjs`, `package.json` |
| Policy and workflow | `lib/service-plans/access.ts`, `policy.ts`, `service.ts`, `runtime.ts`, `http.ts`, `pages.ts`, `commands.ts` |
| Plan UI/API | `app/(seller)/work/service-plan/{page.tsx,actions.ts,[engagementId]/page.tsx}`, `components/service-plans/{forms.tsx,terms.tsx,labels.ts}`, `app/api/service-plans/{route.ts,[engagementId]/route.ts}` |
| Navigation/transport | Seller and Admin layouts, `components/seller/seller-header.tsx`, `seller-navigation.tsx`, workspace My work page, `lib/data/http.ts` (larger bounded plan bodies; existing default preserved) |
| Verification | `tests/service-plans.integration.test.ts`, `README.md` |

## PP-009: Brand and range briefs

Open **Work → Brand and range** in the active workspace. Owners and Operators can save incomplete briefs, record research as evidence or assumptions with sources, propose range items before listings exist, and record name/domain/handle checks. Check attribution and dates come from the authenticated account and server. A managed-service plan is not required.

Owners and Operators can submit a dated snapshot to the workspace owner. Only the owner can explicitly authorise a current Reviewer for that specific brief version. An owner editing the brief can name a Reviewer at submission. Reviewers see only briefs assigned to them, can read retained history, and can decide only a current version assigned to them while their workspace membership remains valid. Platform Admin, intake and service-plan assignments grant no brief access by themselves.

Submission freezes the creative wording, proposed range, research, checks, review scope and outstanding work at that time. Changes since the previous submission appear alongside the snapshot. Material edits supersede a pending review; an unchanged save preserves it. Acceptance and requested changes retain the original actor, server timestamp and comments. Accepted wording stays available while later revisions are prepared. Requested changes require comments. Repeated and competing decisions cannot create two outcomes.

Missing assets, unresolved rights and open decisions have their own responsible person, status and next action. They remain visible in the review summary and beside the affected range item after acceptance. A range item linked to a real workspace draft uses a PP-004 task; provisional items and overall-brief issues work without creating a listing. Linked task progress remains canonical, and its completion never accepts the brief. Reviewers cannot open tasks or read their completion evidence through a brief. Revoked assignees remain visible for reassignment and their historical actions are retained.

Migration: `prisma/migrations/20261202030000_brand_discovery_briefs/migration.sql` adds brief, range, research, check, issue, completion, version, decision and audit records. It preserves existing workspaces, drafts, tasks, approvals and service plans. Composite foreign keys enforce workspace boundaries; uniqueness and database guards protect review snapshots. With the dev server stopped, run `npm run db:up`, then `npm run db:migrate`, and restart. The migration is already named; do not create another one for this feature. Releases use `npm run db:migrate:deploy`. No new environment variables are required.

Two-profile walkthrough:

1. Use a verified workspace owner as the editor. Invite another verified account as a Reviewer through **Settings → People and permissions**, then accept the invitation in the second profile. No service plan is needed.
2. In the owner's workspace, create a T-Rex nursery draft. Open **Work → Brand and range**, start **CosyHousePrints**, and save a partial brief. Refresh, then add UK nursery buyers, Etsy as the initial channel, UK delivery, a buyer observation with its source, a comparable listing link and a proposed palette.
3. Add three proposed prints. Link the T-Rex item to the real draft; leave the other two provisional. Add an **Unresolved right** against T-Rex: font licence outstanding, responsible owner or Operator, next action to obtain the commercial licence, and the evidence expected. It appears beside T-Rex and creates one genuine My work task.
4. Choose the Reviewer, state that review covers the audience, opening range and visual direction while the font licence remains outstanding, and submit version 1. In the Reviewer profile, open **Brand and range** and request a warmer palette with comments.
5. In the editor profile, open the working brief, revise the palette and submit version 2 to the same Reviewer. The Reviewer checks the before/after wording and accepts that exact version. Refresh both profiles: version 2's palette is accepted, version 1 retains the correction reason, and the T-Rex font licence remains open beside the print and in the summary.
6. Open the linked My work task as an editor and use **Return to brief** to return. Task completion records evidence only; it cannot decide a review. A later creative edit requires another submitted version and leaves the accepted wording in history.

Verification uses disposable PostgreSQL and locally captured invitation emails. `tests/workspace-briefs.integration.test.ts` covers the two-version nursery journey, exact snapshots and provenance, task separation and privacy, incomplete drafts, unchanged saves, stale and concurrent decisions, revoked access, workspace and brief assignment boundaries, and migration preservation from the genuine PP-008 schema. Later task linkage preserves in-progress, waiting and blocked states; completed issues must be reopened explicitly before linking.

Verification on 1 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**165 passed**, including **20 brief checks**) and `npm run build` passed. The production Chrome walkthrough passed **21 checks** in separate owner/editor and Reviewer contexts: warm-palette correction and exact version 2 acceptance, retained version 1 feedback, live T-Rex rights work, task completion remaining separate from acceptance, revocation, keyboard-operated form disclosure controls, and 360px/desktop layouts. There were no browser/runtime errors, horizontal overflow or same-client PostgreSQL warnings. All temporary application, browser and database processes were cleaned up. The persistent development database was not reset or migrated.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema and migration | `prisma/schema.prisma`, `prisma/migrations/20261202030000_brand_discovery_briefs/migration.sql` |
| Permissions and workflow | `lib/workspaces/access.ts`, `brief-policy.ts`, `briefs.ts`, `brief-runtime.ts`, `brief-commands.ts`, `tasks.ts` |
| Brief UI and API | `app/(seller)/work/brand-range/page.tsx`, `app/(seller)/workspaces/[workspaceId]/brand-range/{page.tsx,actions.ts,[briefId]/page.tsx}`, `components/briefs/*`, `app/api/workspaces/[workspaceId]/briefs/{route.ts,[briefId]/route.ts}` |
| Navigation and return links | `components/seller/{seller-header.tsx,seller-navigation.tsx,workspace-picker.tsx}`, workspace My work and task detail pages |
| Verification | `tests/workspace-briefs.integration.test.ts`, `README.md` |

## PP-010: Merchant ownership and policy checklist

Open a saved shop from **Home → Your local shops** or **Set up my shop → Saved local shops**, then choose **Open market checklist**. **Work → Shop checks** also opens the active workspace's saved shops or the Reviewer's assigned items. A checklist belongs to one real shop and one explicitly selected sales market. `GB` selects the United Kingdom (`UK` is normalised to `GB`). Reopening the same shop and market preserves its six entries, evidence and history; it does not create duplicates or listings.

| Item | Merchant record |
| --- | --- |
| 04.01 | Shop, domain and provider account owners; delegated access and its scope. |
| 04.02 | Provider, identity/payment check and responsible merchant; external completion date and reference. |
| 04.04 | Marketplace payout recipient and the person responsible for supplier charges. |
| 04.05 | Delivery, returns and cancellation policy applicability, exact wording, version labels and references for the selected market. |
| 04.07 | Recovery contact and the person able to revoke provider access. |
| 04.09 | Trader/product information and the scope the named responsible reviewer must assess for that sales market. |

The verified workspace owner edits and attests to merchant checks. Operators receive no additional access to shop, payment or recovery information. The owner explicitly names a current Reviewer for each item; a Reviewer can read only their currently assigned items and those items' history, then decide only the current submitted version. Reassignment removes the former Reviewer's item access. Workspace membership, intake, a service-plan assignment or platform Admin status alone cannot grant checklist access. Owners can explicitly name themselves where appropriate, but must still make a separate reviewer decision. An unavailable pending reviewer is flagged for owner reassignment.

Save an incomplete working record before reporting completion. The provider destination identifies where the merchant performs the external action; provider links accept public origin/path addresses without credentials, queries or fragments. There are no upload or credential fields. Use names, responsibility descriptions and a short single-line reference of up to 240 characters. Passwords, recovery codes, identity documents and full banking details stay outside the checklist.

**Record merchant completion and send for review** saves the completion date, authenticated merchant, server recording time, evidence reference and immutable reviewed snapshot together. A future completion date is rejected using the London calendar day. A **Not applicable** report needs a reason and assessment date; each individual policy can also be marked not applicable with its own reason. Completion is a merchant report, never reviewer acceptance or marketplace authorisation.

The review screen repeats the exact shop, market and version beside the decision controls. An explicit acceptance or requested-changes decision records its actor, server time and comments; changes require comments. A material edit supersedes a pending version and requires fresh completion/review. Unchanged saves preserve the existing review. Earlier accepted policy wording stays in history and does not cover changed wording. **Reopen merchant completion to correct evidence** creates a fresh working revision for a corrected date or reference without rewriting earlier evidence. Duplicate completion/decision requests retain the original records; competing decisions have one outcome. Every protected read and write rechecks current permissions.

Migration: `prisma/migrations/20261202050000_shop_ownership_policy_checklists/migration.sql` adds checklist, item, submitted evidence/version, decision and audit tables. Composite keys keep each item in its shop, workspace and market; database guards protect submitted evidence, terminal decisions and item scope. Existing shops, provider connections, tasks, approvals, briefs and service plans are preserved. With the dev server stopped, run `npm run db:up`, then `npm run db:migrate`, and restart. The migration is already named. Releases use `npm run db:migrate:deploy`. No new provider configuration or environment variables are required.

Owner and Reviewer walkthrough:

1. Use two verified accounts in separate browser profiles. As owner, invite the second account as a workspace Reviewer using **Settings → People and permissions**. Accept the invitation in that profile.
2. Create or open **CosyHousePrints**, follow its saved-shop checklist link, and open the **GB** market. Verify the six checklist items remain the same after refreshing and reopening the market.
3. Open **04.01**, record the Etsy account owner, domain situation, relevant provider owners and delegated access. In **04.04**, record the payout recipient and supplier billing contact. Save and refresh each working record.
4. For **04.02**, name the provider, check and responsible merchant, record the provider website address, and choose the Reviewer. Perform the actual external step on the provider's website. Back in DoodleFleet, supply its completion date and a short non-sensitive reference, then record merchant completion. Refresh: the evidence remains, while the review is still awaiting a separate decision.
5. In the Reviewer profile, open **Work → Shop checks** and accept that specific submitted item. Other unassigned shop items remain inaccessible.
6. As owner, open **04.05** for CosyHousePrints/GB. Enter the merchant's delivery, returns and cancellation wording with version labels, or explicit not-applicable reasons, then submit completion evidence to the named Reviewer. Have the Reviewer accept version 1.
7. Change the returns policy version label and wording, save, and submit a fresh completion/reference. The new version is awaiting review; **Retained acceptance** still opens version 1 with its exact original policy and decision. Open either version after refresh to compare the shop, market, wording, evidence and reviewer history.
8. Revoke the Reviewer's workspace membership while their pending form is open. Its next decision fails; the owner's checklist identifies the reassignment needed. Another shop, even within this workspace, has separate entries and cannot substitute this item's ID.

Verification on 1 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**186 passed**, including **21 PP-010 checks**) and `npm run build` passed. The disposable PostgreSQL integration tests use real verified sessions and captured invitation emails; they cover all six items, genuine PP-009 migration preservation/schema consistency, exact policy history, unchanged/stale saves, evidence dates, not-applicable reasons, repeated and competing requests, per-item/shop/market/merchant isolation, reviewer reassignment and revocation, database immutability guards and unchanged provider authorisation.

The real production Chrome walkthrough passed **19 checks** in separate owner and Reviewer contexts, including ownership and supplier billing records, external completion evidence after refresh, exact policy version 1 acceptance, version 2 awaiting review, opening the original version 1 decision while current readiness still shows version 2, not-applicable evidence, keyboard navigation, 360px/desktop layouts and revocation from an open decision form. There were no browser/runtime errors, horizontal overflow or same-client PostgreSQL warnings. No external emails were sent; all temporary browser, app and database processes were cleaned up. The persistent development database was not reset or migrated.

Changed-file map:

| Area | Files |
| --- | --- |
| Data and permissions | `prisma/schema.prisma`, `prisma/migrations/20261202050000_shop_ownership_policy_checklists/migration.sql`, `lib/workspaces/access.ts` |
| Workflow and validation | `lib/workspaces/shop-checklist-{policy,commands,runtime}.ts`, `lib/workspaces/shop-checklists.ts` |
| Checklist UI/API | `app/(seller)/work/shop-checklists/page.tsx`, `app/(seller)/workspaces/[workspaceId]/shop-checklists/page.tsx`, `app/(seller)/workspaces/[workspaceId]/shops/[shopId]/checklist/{page.tsx,actions.ts,[itemId]/page.tsx}`, `components/shop-checklists/*`, matching `app/api/workspaces/[workspaceId]/shop-checklists` and `shops/[shopId]/checklist` routes |
| Existing journey | Shop setup page, workspace Home component, seller header/navigation/workspace picker, workspace My work page |
| Verification | `tests/shop-checklists.integration.test.ts`, `README.md` |

## PP-011: Shop setup and channel configuration

**Home → Set up my shop** still creates a local shop, then opens its named setup editor at `/workspaces/[workspaceId]/shops/[shopId]/setup`. **Shops** lists manageable shops in the active workspace, with direct setup links, intended channel and actual connection metadata. The personal `/shops` entry resolves the personal workspace. Saved shop links on Home and the original create-shop screen also open the editor. **Shop checks** and the authoritative PP-010 checklist remain available.

Shop management uses the existing verified workspace-owner permission. Operator, Reviewer, intake, service-plan and platform Admin roles do not grant shop setup access. Every page, action and API rechecks current authority and the shop's workspace. Forms carry their exact shop ID and saved revision. Shop switching clears unsaved configuration, validation/action messages, channel-confirmation inputs and buyer-review inputs, including when Next.js restores a hidden Activity route. The server still rejects stale writes and reviews after another saved revision or material policy edit.

The editor has six areas: ordered **Shop sections**, **Branding** logo/banner references, **About and FAQs** with ordered questions, **Policies**, **Delivery and processing**, and structured **Product options** such as print size, frame and personalisation. Add, remove and reorder controls are native keyboard buttons. Changes save locally under **Edited in DoodleFleet**. This slice references existing artwork; it does not upload files.

Policies are read directly from this shop's PP-010 **04.05** records for each market. The setup screen shows applicable version labels, not-applicable reasons and current review status, with links to the authoritative wording/history. It does not maintain a second policy editor or copy legal terms into shop configuration. Blank policy records cannot be confirmed on the channel; applicable wording/version fields or explicit not-applicable reasons must be recorded first. Earlier acceptance never approves changed wording.

Each area has a separate **Completed on the channel** confirmation: a date, short reference, authenticated actor and server recording time bound to its saved values and intended channel. Editing a confirmed area marks it **needs checking on the channel**; an unchanged save preserves confirmation, and edits to another area do not invalidate it. Returning values to an older version still requires a fresh check. A policy review decision without changed wording does not invalidate a channel confirmation.

Connection labels come from real `MarketplaceConnection` rows matching the intended channel. No matching row shows **Not connected**; pending metadata shows **Pending**. Other recorded connections are listed separately. Saving configuration, recording channel confirmation or recording a buyer review never changes these rows, makes a marketplace call or asserts that Etsy received settings.

Desktop and mobile buyer checks are independent. Each immutable record saves the public shop URL reviewed, review date, authenticated reviewer, outcome, findings/resolution notes, follow-up action and server timestamp. Issues require findings and a next action. A follow-up can attach only to the same shop, device and channel and cannot predate its parent. A successful follow-up leaves the original issue and its evidence in history. Material local or policy changes flag earlier buyer checks for rechecking. Duplicate requests retain one original record; reused request keys with different evidence fail. History is paged and retains all earlier records.

Migration: `prisma/migrations/20261202060000_shop_setup_configuration/migration.sql` adds configuration, channel-confirmation, buyer-review and setup-audit records. It preserves existing shops, connection state and PP-010 evidence/decisions. Composite foreign keys enforce shop/workspace and follow-up scope; database guards protect immutable evidence. With dev stopped, run `npm run db:up`, then `npm run db:migrate`, and restart. The migration is already named. Releases use `npm run db:migrate:deploy`. No new environment variables or provider credentials are required.

Home-to-buyer-review walkthrough:

1. As a verified owner, use **Home → Set up my shop** to save **CosyHousePrints**. The new shop opens in its setup editor; **Shops** and Home now reopen that same record.
2. Add **Nursery Prints** and **Botanical Prints**, use the move buttons to set their order, reference the logo/banner, add About text and an FAQ about frames. Record a UK delivery profile and processing estimate. Add **Print size → A3** and **Frame → Unframed / Oak-framed** as separate offered values, then save and refresh.
3. Open the policy link to complete or review the shop's authoritative UK policy record in PP-010, then return to setup. Its version labels and review status appear without creating another policy record.
4. Apply/check saved values on the channel's own website. Under **Check saved values on the channel**, record a Branding confirmation with its date and a short reference. Change the local banner reference and save: Branding now needs checking again, while the real connection remains **Not connected** or its recorded **Pending** state.
5. Open the public shop on desktop and record **Passed** with the URL and review date. Record a mobile check with **Issues found**, for example the banner crops the logo, and the next action to correct its crop. After correcting/checking the banner, choose that mobile record under **Follow up an earlier review**, record **Passed**, and explain the resolution. Refresh: both the original issue and follow-up remain visible.
6. Create a second shop through **Shops → Set up my shop**. Switch by the shop links and confirm its configuration, policies, confirmation forms and review history remain separate. Leave invalid or unsaved input in one shop, switch away and reopen it: saved values return with fresh form state.

Verification on 1 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**205 passed**, including **19 PP-011 checks**) and `npm run build` passed. The disposable PostgreSQL tests use real verified sessions and captured invitation emails. They cover genuine PP-010 migration preservation/schema consistency, ordering and refresh, actual connection metadata, group confirmation and unchanged/reverted values, authoritative policy/NA records, stale forms, immutable buyer follow-ups, retries/concurrency, actor/date validation, shop/workspace isolation and fresh authority.

The production Chrome walkthrough passed **16 checks**, including Home-to-create-to-editor navigation, the CosyHousePrints range/FAQ/delivery/options, channel confirmation followed by a changed setting, desktop pass/mobile issue/resolved follow-up history, native shop switching and browser Back/Forward with cleared form/errors and fresh evidence request keys, a real PP-010 policy edit returning fresh to setup, denied Operator/cross-workspace requests, keyboard controls and 360px/desktop layouts. There were no browser/runtime errors, horizontal overflow or same-client PostgreSQL warnings. Connection metadata remained pending and no operational listings/tasks were fabricated. All temporary browser, app and database processes were cleaned up. The persistent development database was not reset or migrated.

Changed-file map:

| Area | Files |
| --- | --- |
| Data | `prisma/schema.prisma`, `prisma/migrations/20261202060000_shop_setup_configuration/migration.sql` |
| Workflow/validation | `lib/workspaces/shop-setup.ts`, `shop-setup-policy.ts`, `shop-setup-runtime.ts`, `shop-setup-commands.ts` |
| UI/API | `app/(seller)/shops/page.tsx`, `app/(seller)/workspaces/[workspaceId]/shops/page.tsx`, `shops/[shopId]/setup/{page.tsx,actions.ts}`, `components/shops/{forms.tsx,presentation.tsx}`, `app/api/workspaces/[workspaceId]/shops/[shopId]/setup/route.ts` |
| Existing journey/navigation | Original shop setup page/actions, PP-010 checklist actions (refresh related setup), workspace Home component, seller header/navigation/workspace picker, workspace My work page |
| Verification | `tests/shop-setup.integration.test.ts`, `README.md` |

## PP-012: Verify and connect an Etsy shop

Open **Shops → the selected shop → Connections** from its setup screen. Only the current verified workspace owner can start consent, confirm a discovered shop, check access or disconnect. Existing Operator, Reviewer, intake, service-plan and platform Admin roles do not grant connection management. No new delegated connection-manager grant is introduced in this slice.

Etsy currently requires authorization-code consent with PKCE S256 and an exact registered HTTPS callback. Requests use the app keystring and shared secret in the `x-api-key` header. This implementation requests only `shops_r`, resolves `/v3/application/users/me`, then validates the returned shop and owner through `/v3/application/shops/{shop_id}`. It requests no listing, publication, transaction or order scopes. Sources checked on 1 December 2026: [authentication](https://developers.etsy.com/documentation/essentials/authentication/), [request standards](https://developers.etsy.com/documentation/essentials/requests/) and [official endpoint specification](https://www.etsy.com/openapi/generated/oas/3.0.0.json).

Existing pending marketplace records remain unverified hints. Consent creates a short-lived attempt bound to the initiating account, sign-in session, workspace and local shop. State is stored as a hash and consumed once; the PKCE verifier and candidate credentials are encrypted. Etsy's discovered name and numeric shop ID appear for explicit merchant confirmation. Confirmation performs a fresh identity/health check before binding. Later consent can reconnect only the shop originally verified for that local record. Denied, expired, superseded or wrong-shop attempts cannot replace a working connection.

**Connected** requires a separate provider-verification record and a successful server check. Seller CRUD cannot set that proof, move/delete a managed connection, or replace its identity using an unverified ID. Shop setup and generic seller reads use proof-derived status; preserved pending hints cannot mask the verified primary link. The screen shows the verified Etsy shop and last successful check even when access later needs recovery.

Credentials use AES-256-GCM with a separate stable encryption key and context bound to the workspace/shop or consent attempt. Token exchange and refresh stay server-side. Provider bodies, codes, tokens and credentials are excluded from client DTOs, audit details and application errors. The callback immediately redirects to a clean shop URL, uses `no-referrer`/private no-store responses, and is excluded from Next development request logging. Server Function argument logging stays disabled. Configure any deployment proxy/access logging to omit callback query strings as well; do not enable credential/header/body debug logging.

Connection checks enforce current deployment permission for the already-known Etsy account before using its credentials, claim an operation before contacting Etsy, then recheck authority and the operation generation before committing. Removing an account from the permitted own-shop list blocks provider use while retaining historical check evidence. Concurrent checks share the refresh result instead of rotating a credential twice. A successful refresh followed by a timeout/rate limit retains the new encrypted token pair and the earlier successful verification, allowing a retry. Confirmed unusable credentials pause local Etsy use and require reconnecting the original shop. Disconnect clears local credentials and active consent attempts, prevents an in-flight request from restoring them, records the actor/time and preserves local drafts and shop configuration.

### Deployment approval and environment

Etsy distinguishes **Seller**, **Personal** and **Commercial** access. Seller access is for the registered seller's own shop; Personal access can support limited approved uses beyond that, while Commercial approval supports broader seller onboarding. DoodleFleet deliberately restricts Seller/Personal deployments to explicit DoodleFleet and Etsy account allowlists. Broad third-party onboarding remains closed until the operator records matching Commercial approval and permitted scope. Merchant consent cannot grant deployment approval. See [Etsy's current access guidance](https://developers.etsy.com/documentation/).

| Variable | Required value / purpose |
| --- | --- |
| `ETSY_APP_ACCESS_LEVEL` | `disabled` by default; record the actual `seller`, `personal` or `commercial` approval. |
| `ETSY_CLIENT_ID` | Etsy app API keystring, kept server-side. |
| `ETSY_SHARED_SECRET` | The shared secret from the same approved Etsy app. |
| `ETSY_REDIRECT_URI` | Exact registered `https://YOUR-DOMAIN/api/etsy/callback`, on the `BETTER_AUTH_URL` origin. |
| `ETSY_TOKEN_ENCRYPTION_KEY` | Independent 32-byte base64 AES key; generate using `crypto.randomBytes(32).toString('base64')`. Keep it stable and back it up securely. Losing/changing it requires reconnecting credentials encrypted with the old key. |
| `ETSY_APP_APPROVAL_REFERENCE` | Non-sensitive reference to the actual Etsy app approval record. |
| `ETSY_APP_APPROVED_AT` | Actual approval date, `YYYY-MM-DD`. |
| `ETSY_APP_APPROVED_SCOPES` | Scopes actually permitted by that approval: `shops_r` for identity, `listings_r` for catalogue reads, `listings_w` for state changes/publishing, and separately `listings_d` for permanent deletion. |
| `ETSY_ALLOWED_USER_IDS` | Comma-separated permitted DoodleFleet account IDs for Seller/Personal mode. |
| `ETSY_ALLOWED_ETSY_USER_IDS` | Comma-separated approved Etsy account IDs for Seller/Personal mode; verified after consent. |

Never prefix these settings with `NEXT_PUBLIC_`. App approval is operator configuration, not a merchant-editable switch. Empty/disabled configuration leaves the Connections screen readable with onboarding unavailable. Plain `http://localhost:3000` remains usable for the rest of DoodleFleet; real Etsy consent requires the registered HTTPS origin, for example a development domain or HTTPS tunnel. Each environment needs its own exact registered callback, app configuration and token-encryption key.

Migration: `prisma/migrations/20261202070000_etsy_verified_connections/migration.sql` adds provider-proof/credential, consent-attempt and audit records plus scoped metadata relations. Existing shops, pending connection hints, drafts, setup, checklist evidence and buyer reviews are preserved. Database guards prevent changing a verified shop's binding and protect consumed consent context and audit history. With dev stopped, run `npm run db:up`, then `npm run db:migrate`, and restart. The migration is already named. Releases use `npm run db:migrate:deploy`.

### Manual own-shop smoke test

1. Register/use an actually approved Etsy app in the [developer portal](https://www.etsy.com/developers). Confirm its current access level, permitted scope and callback requirements there. Populate the environment above from that app's records, using a valid HTTPS `BETTER_AUTH_URL` and exact callback. Record your permitted DoodleFleet and numeric Etsy account IDs for Seller/Personal mode. A local shop ID hint or a public shop lookup is not consent.
2. Start the migrated app on that HTTPS origin and sign in as the verified owner of an existing DoodleFleet shop. Create a disposable local draft so its preservation can be checked. Open the shop's **Connections** link: an old hint remains **Pending**, never Connected.
3. Choose **Connect Etsy**, sign in to the intended Etsy owner account and review the read-only shop consent. Back in DoodleFleet, verify the discovered shop name and ID before choosing **Confirm this Etsy shop and connect**. Refresh and check that the verified identity and successful check time persist.
4. Choose **Check connection**. Confirm a new successful check and no token values in browser responses or application/proxy logs. Saving local setup or channel confirmations must not independently change connection status.
5. Use Etsy's own connected-app controls to revoke consent, then check again in DoodleFleet. Confirm that operations pause and **Reconnect** is offered. Reconnect as the original Etsy owner and explicitly confirm the same shop. A different shop must be rejected without replacing the original binding.
6. Choose **Disconnect Etsy**. Confirm local credentials stop being used and the draft, shop setup, policies and buyer reviews remain. Disconnection in DoodleFleet stops local use; manage any provider-side app consent through Etsy itself.

Verification on 1 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (232 passed; none failed or skipped) and `npm run build` all passed. The focused Etsy/provider/logging run passed 28 checks. Database tests applied the real migrations to disposable PostgreSQL data; existing authentication email tests captured messages locally. The persistent development database was not migrated or reset.

A separate browser fixture passed 14 checks using CosyHousePrints, isolated local HTTPS, real sign-in and mocked Etsy consent/API responses. It demonstrated Pending → discovered identity → explicit confirmation → successful health check → Connected, reload persistence, replay/wrong-shop/denied-consent rejection, rate-limit retry, revoked-access recovery, original-shop reconnection and disconnect. Drafts, setup and pending hints survived. There were no browser errors or horizontal overflow at 360px and 1280px, and actual application logs excluded fixture OAuth states, callback codes and credentials. Temporary browser, server and database resources were cleaned up.

Live verification is separate from automated fixtures. No real Etsy app credentials or merchant consent were supplied in this task, so live own-shop consent, account approval and a real provider health check remain operator/merchant steps using the procedure above.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema/migration | `prisma/schema.prisma`, `prisma/migrations/20261202070000_etsy_verified_connections/migration.sql` |
| Provider/security | `lib/etsy/{config.ts,provider.ts,crypto.ts,connections.ts,status.ts,runtime.ts,commands.ts,http.ts}` |
| Connections UI/API | `shops/[shopId]/connections/{page.tsx,actions.ts}`, `components/etsy/action-form.tsx`, `app/api/workspaces/[workspaceId]/shops/[shopId]/connections/etsy/route.ts`, `app/api/etsy/callback/route.ts` |
| Existing journey | Selected shop setup page, seller header, `lib/data/resources.ts`, `lib/workspaces/shop-setup.ts` |
| Configuration/verification | `.env.example`, `next.config.ts`, `tests/etsy-provider.test.ts`, `tests/etsy-connections.integration.test.ts`, `tests/invitation-logging.test.ts`, `README.md` |

## PP-013: Private artwork and rights register

Open **Studio · Artwork** in the signed-in navigation. The personal entry `/studio/artwork` opens the seller's own library; shared libraries use `/workspaces/[workspaceId]/artwork`. The workspace picker keeps artwork operations in their explicit workspace. Owners and active Operators have separate `artwork:read`, `artwork:upload` and `artwork:rights` grants. Only the owner has `artwork:review`. Reviewer membership, intake/service permissions and platform Admin alone grant no artwork access. Every page, upload/completion/rights request and file retrieval rechecks the verified session and current workspace grant.

Each artwork has a stable ID. A completed master has a permanent version ID, uploader, server date, original filename, verified type, byte size, encoded pixel dimensions, transparency metadata and SHA-256 checksum. PNG and JPEG originals are supported, including transparent PNGs and 7200 × 9000 masters. The private upload limit is **100 MiB per file and 100 million decoded pixels**, one image per file. These are DoodleFleet master limits, independent of Etsy listing limits. Full decoding checks the stored image; validation never resizes, re-encodes or strips metadata from the original bytes. [Sharp's input validation documentation](https://sharp.pixelplumbing.com/api-constructor/) describes the decoder limits used here.

Uploads use server-generated staging keys and a ten-minute signed PUT restricted to the declared type and byte length. The server reads the staging object once, validates those exact bytes and writes them to a separate version key with conditional create semantics. The browser's upload URL cannot overwrite that key. Completion is claimed for five minutes and rechecks the grant before committing. Duplicate completion resolves to the existing version or reports that validation is in progress; uncertain writes are recovered only if the immutable object's checksum matches. Failed or interrupted attempts remain visible and can be completed by their original uploader for 24 hours, or retried as a new upload. A failed replacement preserves the previous completed master. [R2 presigned URLs](https://developers.cloudflare.com/r2/api/s3/presigned-urls/) and [S3 API compatibility](https://developers.cloudflare.com/r2/api/s3/api/) were checked on 1 December 2026.

Private previews and downloads pass through the authenticated DoodleFleet file endpoint, with `private, no-store`, `nosniff` and `no-referrer` headers. No public or signed download URL is issued. The server verifies the retained size/checksum and rechecks membership after reading storage. A version 1 file URL continues to return version 1 after a replacement. App responses omit object keys and credentials; only the authorised upload response contains the short-lived staging URL. Artwork request logging is disabled, Server Function argument logging remains disabled, and raw provider errors never reach the browser. Configure infrastructure/access logging to omit presigned query strings, request/response bodies and private reference values; do not enable SDK credential/header logging.

Rights are separate from file completion. Save creator/holder, ownership or licence basis, permitted uses, exclusivity, merchant creative involvement, AI and production disclosures, a supporting note/link and an optional real workspace brand brief. An incomplete record is allowed and lists missing fields. The owner can explicitly mark a complete rights revision reviewed. Each saved change appends an immutable revision with actor and timestamp; a material edit starts an unreviewed revision while preserving the earlier reviewed wording. Replacement files start their own rights record, avoiding an assumed grant for different artwork. Supporting brand references are notes/links, not additional evidence-file uploads, and external links are never fetched by the server.

### Private R2 setup

Use a dedicated private R2 bucket. Disable its public `r2.dev` URL and public custom domains. Create an **Object Read & Write** API token restricted to that bucket and store its S3 credentials only on the server. Keep production and test buckets/credentials separate. The app's normal upload path signs only `artwork-staging/` keys; immutable originals use `artwork-versions/`. Cloud account administrators can still manage bucket contents, so restrict administrative access. See [R2 API token permissions](https://developers.cloudflare.com/r2/api/tokens/).

| Variable | Purpose |
| --- | --- |
| `R2_ACCOUNT_ID` | Cloudflare's 32-character account ID. |
| `R2_BUCKET_NAME` | The dedicated private bucket name. |
| `R2_ACCESS_KEY_ID` | Bucket-scoped token's S3 access key ID. |
| `R2_SECRET_ACCESS_KEY` | Matching secret access key. |
| `R2_JURISDICTION` | Empty for the default endpoint, or the bucket's `eu`, `us` or `fedramp` jurisdiction. |

Without valid R2 settings, artwork reads and existing metadata remain available; a new upload fails visibly and remains incomplete. There is no production local-storage or authentication bypass. Server reads/writes and image validation have bounded timeouts; allow enough memory for a 100 MiB buffer and decoded 100-million-pixel image, and enough request time for completion. Monitor resource use before raising these limits.

Set bucket CORS for the exact DoodleFleet origins that may upload, including the port for local development. For example, replace the production domain below with the actual app domain:

```json
[
  {
    "AllowedOrigins": ["https://app.example.com", "http://localhost:3000"],
    "AllowedMethods": ["PUT"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 600
  }
]
```

Keep only the origins used by that bucket's environment. CORS permits browser requests; the presigned signature authorises them. The browser sets the signed Content-Length from its File body. Add a lifecycle expiry of **at least two days** for `artwork-staging/` to cover the 24-hour completion recovery window. Never apply that expiry to `artwork-versions/`. No background cleanup infrastructure is introduced: a final object written before a failed database commit can remain private and unreferenced for later reconciliation. See [R2 CORS configuration](https://developers.cloudflare.com/r2/buckets/cors/).

Migration: `prisma/migrations/20261202080000_private_artwork_register/migration.sql` adds artwork, upload-attempt, immutable version and append-only rights tables with workspace-scoped relationships and database guards. Existing drafts, shops, briefs and Etsy connections are preserved. Stop dev, run `npm run db:up`, then `npm run db:migrate`, and restart. The migration is already named. Releases use `npm run db:migrate:deploy`.

### Reproducible local verification and walkthrough

No R2 credentials are needed for the automated fixture path:

```bash
npm run db:generate
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/artwork*.test.ts
```

The fixture creates disposable PostgreSQL data, applies real migrations and captures verification/invitation emails locally. Its storage implementation retains private buffers in memory; a test-only module loader connects actual API handlers to that service. Storage unit tests also exercise real offline AWS signing and mocked S3 transport. No fixture endpoint or test authentication mode is included in production.

For a manual upload using configured private R2, sign in as the verified owner, open **Studio · Artwork**, enter **T-Rex nursery print** and select a transparent PNG. Upload, open its version and compare its dimensions/checksum with the source. Expand **Edit rights**, complete the rights/disclosure fields, attach a supporting brand reference or workspace brief, and save. Refresh to check persistence. The owner may separately mark that rights revision reviewed. Upload a revised master from the same artwork page, then use **Download version 1** and **Download version 2** to compare each with its original fixture (`Get-FileHash -Algorithm SHA256 PATH` in PowerShell). Interrupt an upload or try an invalid file to see its incomplete attempt while the previous master remains available. A revoked Operator's next upload, rights save or fresh file request must fail.

Verification on 1 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**257 passed**, none failed or skipped) and `npm run build` passed. The focused artwork suite passed **25 checks**, including genuine PP-012 migration preservation/schema consistency, transparent 7200 × 9000 decoding, exact version checksums, reviewed rights retention, concurrent completion, an uncertain immutable-write response followed by changed staging bytes, interrupted/invalid/failed replacement recovery, forged context, workspace isolation, and revocation before completion or during file retrieval. All database verification used disposable clusters and captured test emails locally; the persistent development database was not migrated or reset.

A separate production Next/Chrome walkthrough passed **16 checks** with mocked R2 transport: native file upload, rights/brand-reference persistence after refresh, replacement and both original checksums, native private preview rendering at 7200 × 9000, incomplete upload recovery, duplicate completion, cross-workspace denial, Operator revocation, keyboard mobile navigation and 360px/1280px layouts. There were no browser errors, horizontal overflow or overlapping PostgreSQL query warnings. Actual application logs excluded fixture R2 credentials, upload signatures and private evidence. Temporary browser, application, storage-fixture and database resources were cleaned up. **No live R2 credentials were used**; real bucket permissions, CORS and a production upload still require the configured bucket and the manual procedure above.

Changed-file map:

| Area | Files |
| --- | --- |
| Data and permissions | `prisma/schema.prisma`, `prisma/migrations/20261202080000_private_artwork_register/migration.sql`, `lib/workspaces/access.ts` |
| Private storage and service | `lib/artwork/{config,image,storage,policy,service,runtime,http}.ts` |
| Library and versions | `app/(seller)/studio/artwork/page.tsx`, `app/(seller)/workspaces/[workspaceId]/artwork/**`, `components/artwork/**` |
| API | `app/api/workspaces/[workspaceId]/artworks/**` |
| Navigation and configuration | Seller header/navigation/workspace picker, `next.config.ts`, `.env.example`, package files, `README.md` |
| Verification | `tests/artwork*.test.ts`, `tests/helpers/artwork-runtime*` |

## PP-014: Durable artwork previews and progress

From **Studio · Artwork**, choose **Generate preview** beside a specific completed master, or select up to 25 exact versions in a batch. The artwork library also supports batches of the current versions on its page. Preview settings are 512, 1024 or 1600 pixels on the longest edge, without enlargement. The worker creates a PNG while preserving aspect ratio and transparency; it never changes the original master. [Sharp's resize](https://sharp.pixelplumbing.com/api-resize/) and [output](https://sharp.pixelplumbing.com/api-output/) documentation were checked on 2 December 2026.

The web request authorises the verified account, then commits the workspace, requester, version IDs, normalised settings, renderer identity and job items before returning a job link. No image processing or storage transfer occurs in that request. A batch is separate from its logical outputs: matching workspace/input-version/settings/renderer combinations share one durable output even across several jobs. A repeated request key returns the same job; changing its request data is rejected. The renderer identity includes the pinned Sharp/libvips implementation so a changed renderer cannot silently stand in for the submitted one.

Open **Work → Jobs and alerts** at `/workspaces/[workspaceId]/jobs`. Each job shows real queued/running/completed/failed counts, its requester and date, and each item's exact source version, settings, result or useful error. Active job details poll every two seconds; the list refreshes every five seconds while visible. Closing the browser does not affect execution. Refreshing or reopening reads persisted database state. Successful outputs remain available when a neighbouring batch item fails; **Retry failed item** queues only that failed logical output.

### Run the web app and worker locally

The additive migration is `prisma/migrations/20261202090000_durable_artwork_render_jobs/migration.sql`. It adds batch requests/items, deduplicated render work and explicit retry records, with scoped foreign keys and immutable request/input/completed-output guards. Existing PP-013 masters, rights revisions and storage keys remain unchanged. With dev stopped, prepare the local database:

```powershell
npm run db:up
npm run db:migrate
```

The migration is already named. Configure the same `DATABASE_URL` and private R2 settings documented for PP-013. In one terminal, start the web app:

```powershell
npm run dev
```

In a second terminal from the same repository, start the separate worker:

```powershell
npm run render:worker
```

`RENDER_WORKER_CONCURRENCY=1` is the default; valid values are 1–4 **per process**. Native image processing uses one thread per operation. Account for worker replicas and memory for a high-resolution source when increasing concurrency. The worker loads `.env.local` before `.env`, while existing process environment settings take precedence. `tsx` is a runtime dependency and the command enables the server-only module condition. For a single polling cycle that processes at most the configured concurrency and then exits:

```powershell
npm run render:worker -- --once
```

An empty cycle exits promptly. The continuous command polls every two seconds when idle. Ctrl+C/SIGTERM stops new cycles and drains the current bounded set; a forced stop leaves recoverable claims. Worker logs contain start/stop messages and aggregate outcome counts, never object keys, credentials, signed URLs or private evidence.

### Claims, recovery and private results

Workers use PostgreSQL row locks with `SKIP LOCKED`, consistently acquiring the workspace lock before the render row. Each claim has a persisted UUID and a **six-minute lease**. Two workers cannot hold the same live claim. An expired lease is reclaimable after a crash; automatic attempts are limited to three, with five- and ten-second backoffs for retryable failures. Invalid input, unavailable authority or a renderer-version mismatch requires attention instead of endless retries. Explicit retries retain total attempt counts and record their own authenticated actor/time. PostgreSQL documents [`SKIP LOCKED` for queue consumers](https://www.postgresql.org/docs/18/sql-select.html#SQL-FOR-UPDATE-SHARE).

The worker verifies the exact master checksum, rechecks current workspace authority before processing, before writing and before committing, writes the output with conditional create semantics, then reads it back and verifies PNG dimensions and checksum. Only then does it mark the item completed. A crash after upload is recovered by comparing the existing immutable output with the deterministic render. Lease checks and conditional state updates fence late workers, and completed outputs cannot be reversed. Each output belongs to one input version; version 1 finishing after version 2 cannot change version 2's preview.

The current PP-013 grants apply: owners and active Operators can queue/retry; artwork readers can inspect jobs and retrieve results. Reviewer membership or platform Admin alone grants no artwork/job access. Execution checks current authority from a linked request or explicit retry. A revoked requester's queued grant cannot execute; an independently valid linked owner's request can still authorise the shared output. Result endpoints proxy private bytes, verify size/checksum and recheck access after storage reads. No public or signed result URL is returned. Browser upload capabilities still cover `artwork-staging/` only; previews use the server-only `artwork-previews/` prefix. Keep that prefix private and outside the staging expiry rule.

### Railway worker service

Use two services from the same repository and release. Both build with `npm run build`; the web start command is **`npm run start`**, and the separate worker's start-command override is **`npm run render:worker`**. Preserve the repository's `scripts/`, `lib/`, TypeScript configuration and generated Prisma client in the worker image; the Next standalone web bundle alone is insufficient. Set the same environment's database and private-bucket credentials on both services, plus optional `RENDER_WORKER_CONCURRENCY` on the worker. The worker needs no public domain, HTTP port or HTTP health-check path. Configure process restart on failure so temporary infrastructure outages can resume persisted work. See [Railway services](https://docs.railway.com/services) and [start-command overrides](https://docs.railway.com/deployments/start-command).

Run **`npm run db:migrate:deploy`** once as the release's database migration step before starting the new web/worker code. Stop or drain old workers when changing renderer implementations; old completed results remain readable, and queued work for an unavailable implementation reports that a new preview should be queued. Each environment needs its own database, R2 bucket/credentials and worker. There is no browser timer, in-process web background task or new external queue dependency.

### Seller walkthrough and local fixtures

1. Stop the worker. Open a saved T-Rex artwork, choose an exact version and **Generate preview**. The web request returns a job link promptly. Refresh: it remains Queued. Close the page.
2. Start `npm run render:worker`, then return through **Jobs and alerts**. Open the job and its completed private PNG. Its longest edge is bounded by the saved setting; its proportions/transparency and original master remain intact.
3. Select several versions to queue a batch. A failed item shows its error and retry action; successful neighbours remain downloadable. Correct the underlying problem, then retry only the failed item. Refresh to verify persisted counts and its new outcome.
4. Reopen each source link to its exact artwork version. Another workspace and a revoked member must be denied on direct job, retry and result requests.

The reproducible fixture command needs **no live R2 credentials**:

```powershell
npm run db:generate
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/render*.test.ts
```

It uses disposable PostgreSQL, real migrations/sessions, captured local emails and the PP-013 private storage fixture pattern. Test-only loaders inject storage into actual API handlers and the separate worker process; production has no fixture endpoint or storage/authentication bypass. Real bucket permissions and a production R2 smoke test remain deployment steps.

Verification on 2 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**277 passed**, none failed or skipped) and `npm run build` passed. The focused render suite passed **20 checks**, including preservation of genuine PP-013 masters/rights and schema consistency, prompt queue persistence with the worker stopped, exact PNG/JPEG previews, duplicate request/output deduplication, independently retryable batches, two claimers, abandoned leases, crash-after-upload recovery, readback failure, late workers, version 1 finishing after version 2, immutable history, workspace isolation and revoked execution/download grants. It also ran the documented Node worker command as a separate process against persisted work.

A production Next/Chrome walkthrough passed **16 checks** with a separate actual Node worker and mocked R2 transport. It closed the initiating page before starting the worker, then reopened the completed job and verified the generated PNG, transparency and unchanged original checksums. It also exercised live polling, three bounded failures followed by failed-item retry without rerendering the successful neighbour, duplicate submission, direct-access denial, revoked access, keyboard navigation and 360px/1280px layouts. There were no browser errors or horizontal overflow; actual web/worker logs excluded credentials, upload signatures and private evidence. All temporary application, worker, browser, storage-fixture and database resources were cleaned up. The persistent development database was not migrated or reset, and no live R2 credentials were used.

Changed-file map:

| Area | Files |
| --- | --- |
| Durable records | `prisma/schema.prisma`, `prisma/migrations/20261202090000_durable_artwork_render_jobs/migration.sql` |
| Queue and worker | `lib/render-jobs/{policy,service,renderer,worker,runtime}.ts`, `scripts/render-worker.mjs`, `package.json` |
| Private outputs | `lib/artwork/storage.ts`, workspace jobs API routes |
| Progress and entry points | `components/render-jobs/**`, personal/shared jobs pages, artwork list/detail pages, seller navigation/workspace picker |
| Configuration and verification | `.env.example`, `next.config.ts`, `tests/render*.test.ts`, render fixture helpers, `README.md` |

## PP-015: Print sizes, ratios and preflight

Open **Studio · Artwork**, choose a specific completed master version and select **Prepare print file**. Preparations are saved under that artwork, with dated immutable revisions and the original master version recorded on each. Owners and Operators can prepare, render and record visual clipping checks using PP-013 artwork permissions; only the workspace owner can approve a print file. Platform Admin or Reviewer membership alone grants no print access. Approval does not publish a listing or contact a print supplier.

The editor supports ISO **A0–A10**, **2:3**, **3:4**, **4:5**, **11:14** and **5:7** in portrait or landscape. It records actual physical width/height and inches, centimetres or millimetres. ISO sizes use their standard millimetre dimensions; ratio sizes permit a chosen physical width with the matching height. Choose **Fit whole artwork** or **Fill and crop**, reposition retained pixels and choose a uniform white, black or transparent border. PNG and JPEG outputs record format and quality; JPEG transparency is flattened to white.

Crop coordinates use the exact original **encoded master-pixel grid**, never a scaled thumbnail. JPEG EXIF orientation metadata does not rotate that grid. The editor shows cut edges, retained pixels, protected areas, border and final dimensions before rendering; inspect the generated proof to confirm the intended orientation and content. A centred, borderless 2:3 fill of a 7200 × 9000 master retains **6000 × 9000 at x=600**, removing 600 pixels from each side.

### Source quality and visual checks

The initial merchant default is a **required minimum of 300 effective source PPI**, labelled separately from verified supplier requirements. This slice records **no verified supplier requirement** and does not invent one from the merchant default. Preflight uses pixels remaining after cropping divided by the physical area actually occupied by the artwork, accounting for border and fit letterboxing. It uses the requested physical size, including fractional dimensions, rather than deriving physical quality from rounded output pixels or density metadata.

For example, an 8 × 10 inch output at 300 PPI is **2400 × 3000 pixels**. A borderless 1200 × 1500 source printed at 16 × 20 inches supplies **75 source PPI** and fails. Upscaling it or writing 300-PPI density metadata cannot change that result. Use a higher-resolution master, a smaller printed artwork area or an appropriate border to resolve insufficient resolution. A fractional size can remain below 300 source PPI even when output-pixel rounding happens to produce the same pixel dimensions as a passing size.

Known text/protected areas can be recorded with labelled rectangles in original pixels. Any area crossing the retained trim boundary blocks approval; reposition the crop, use Fit whole artwork or revise the master. DoodleFleet does not infer text bounds from flattened artwork. A completed generated crop proof and an explicit **visual clipping check** are required before approval, even when no protected rectangles were supplied.

### Exact proof, full file and approval

Save settings, choose **Generate crop proof** and **Render print file**, and follow progress through the existing **Jobs and alerts** pages. Both run in the existing `npm run render:worker` process. The proof is a downsample of the actual encoded full-file canvas, so it shares the same original-pixel extraction, border, format and quality decisions. The render identity includes exact master version, physical size/units, crop position/rectangle, border, output format, quality and renderer implementation. Matching retries reuse the logical output.

Print jobs retain PP-014 claiming, bounded retries and private conditional writes/readback checks. Print items use an eight-minute lease; ordinary PP-014 previews retain six minutes. Uploaded masters remain limited to 100 million pixels. Print outputs have a separate **200-million-pixel / 100 MiB** limit to accommodate A0 at 300 PPI; source quality can still fail for an oversized printed artwork area. Keep worker concurrency at 1 initially and budget at least 3 GiB of memory for large print formats. PNG proofs are bounded to a 1600-pixel longest edge. Existing R2 credentials apply to the private `artwork-prints/` prefix; keep it outside the staging expiry policy and unavailable to browser upload signatures. [Sharp resize](https://sharp.pixelplumbing.com/api-resize/), [composite](https://sharp.pixelplumbing.com/api-composite/) and [output/density](https://sharp.pixelplumbing.com/api-output/) documentation was checked on 2 December 2026.

The owner must inspect the completed full file and explicitly approve it. The server blocks approval for failed source quality, a trim failure, an exceeded output limit, missing visual review, stale revision or mismatched output checksum. Approval records the actor, server time, exact settings and checksum. Changing crop, border, master or output settings saves a fresh revision with fresh review requirements. Earlier masters, reviewed wording and approved files remain retrievable. Proofs and full files are pinned to their review/approval render IDs; later renderer outputs cannot replace an already reviewed or approved file. A new renderer requires a fresh preparation/review when its output differs.

### Migration, commands and walkthrough

Migration: `prisma/migrations/20261202100000_print_preflight_approvals/migration.sql` adds print preparations, immutable revisions, render links, visual reviews and approvals. It extends the existing output guard for print-specific PNG/JPEG files while retaining PP-014 preview limits. It preserves existing artwork, rights, jobs and completed previews. With dev stopped:

```powershell
npm run db:up
npm run db:migrate
```

The migration is already named. Releases use `npm run db:migrate:deploy`. Start web and worker in separate terminals with the same database/private R2 settings:

```powershell
npm run dev
```

```powershell
npm run render:worker
```

Railway keeps the existing two-service configuration: web starts with `npm run start`, worker with `npm run render:worker`. Stop/drain old workers before migrating and starting the new print-capable release.

1. Open a 7200 × 9000 T-Rex master and **Prepare print file**. The initial 4:5, 8 × 10 inch preparation shows 2400 × 3000 output pixels. Select 2:3 and Fill and crop to inspect the centred 6000 × 9000 source crop; move it with the original-pixel sliders if needed.
2. Set the intended physical size, border and format; save the revision. Generate its crop proof and full file. Leave the page if desired, then return through Jobs and alerts or the artwork's saved preparations.
3. Inspect the generated proof, confirm the visual clipping checkbox and record the check. Inspect the completed full file, then approve its exact checksum as owner. Refresh and download the approved print.
4. Change the crop or choose a replacement master. The new revision needs its own proof, visual check and approval. Earlier approved revisions remain downloadable in history. A failed render can be retried from its job without rerendering successful outputs.
5. Try a 1200 × 1500 source at borderless 16 × 20 inches. It displays 75 source PPI and blocks approval. Try a protected rectangle crossing the crop edge to see the required trim failure.

The reproducible local fixture path needs no live R2 credentials:

```powershell
npm run db:generate
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/print*.test.ts
```

It uses real disposable PostgreSQL migrations and verified sessions, locally captured emails, the private storage fixture and existing worker implementation. No production fixture endpoint or authentication bypass is added.

Verification on 2 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**300 passed**, none failed or skipped) and `npm run build` passed. The focused print suite passed **23 checks**: genuine PP-014 migration preservation/schema consistency, all ISO/ratio/orientation/unit combinations, exact centred 6000 × 9000 edge-marker extraction, 2400 × 3000 output, matching proof/full edges, border-aware and fractional-size source PPI, 75-PPI rejection, PNG/JPEG worker outputs and quality identities, required clipping review, stale/duplicate/concurrent decisions, immutable approved-file history, failed retry, isolation and revocation. Future-renderer tests prove that later proof/full objects cannot replace a reviewed or approved file. Temporary database/file fixtures were cleaned up; the persistent development database was not migrated or reset. No live R2 credentials were used.

A production Next/Chrome walkthrough passed **16 checks** using the existing separate Node worker and mocked R2 transport. It exercised native artwork selection and a second preparation after Back, the complete 8 × 10 proof/review/approval/download journey, review checkboxes resetting when output identities change, the centred 2:3 crop and matching edge pixels, three failed attempts followed by Jobs retry, retained approved/master checksums, 75-PPI rejection, protected-area clipping, JPEG encoded-pixel orientation, revoked/other-workspace access, keyboard operation and 360px/1280px layouts. There were no browser errors or horizontal overflow; application/worker logs excluded private evidence and credentials. All temporary application, worker, browser, storage-fixture and database resources were cleaned up. A live R2/supplier print smoke test remains a deployment/merchant step.

Changed-file map:

| Area | Files |
| --- | --- |
| Data and retained decisions | `prisma/schema.prisma`, `prisma/migrations/20261202100000_print_preflight_approvals/migration.sql` |
| Print geometry/workflow | `lib/prints/{geometry,renderer,policy,service,runtime}.ts` |
| Existing queue and private bytes | `lib/render-jobs/{service,worker}.ts`, `lib/artwork/storage.ts` |
| Editor and source entry | `components/prints/**`, selected artwork page, nested print-preparation page, seller header |
| API and job presentation | `app/api/workspaces/[workspaceId]/prints/**`, `components/render-jobs/progress.tsx`, job pages, `next.config.ts` |
| Verification | `tests/print*.test.ts`, `tests/helpers/print-*`, `README.md` |

## PP-016: Room mockup template editor

Open **Studio → Mockup templates** in a personal or shared workspace. The library lists newest-created templates first, with private tested thumbnails, draft opening counts and Create, Edit and Archive actions. The personal entry is `/studio/mockup-templates`; explicit workspace routes are `/workspaces/[workspaceId]/mockup-templates` and `/workspaces/[workspaceId]/mockup-templates/[templateId]`. Switching workspaces keeps that destination. Verified owners and active Operators have explicit `mockups:read` and `mockups:edit` permissions. Reviewer membership or platform Admin status alone grants neither permission. Pages, mutations, source reads and preview downloads recheck current workspace access.

Create a named template, upload a PNG/JPEG room photograph and optionally upload a genuinely transparent PNG overlay. Sources are separate private records; they do not create artificial artwork entries. Original bytes and checksums are retained. Image orientation is applied before measuring the editor canvas and checking overlay alignment. If the dimensions differ, the error identifies both sizes: orient the room image, re-export the overlay at that exact canvas size and upload it again. A fully opaque PNG is not an overlay.

### Corners, ratios and tested placement

Add and name each opening, then click its inside corners in order: **1 top left, 2 top right, 3 bottom right, 4 bottom left**. Drag numbered handles, use arrow keys (Shift moves ten pixels), or enter numeric coordinates. Coordinates are stored in the oriented source-image pixel grid, independent of browser width and editor zoom. Openings can be reordered. Named validation errors identify crossed, coincident, outside-image or unusable corners, and reject positive-area overlap or containment between openings.

The approximate paper-ratio suggestion uses opposite-edge measurements; perspective makes it a guide rather than a measurement of the physical paper. Choose ISO A-series, 2:3, 3:4, 4:5, 11:14 or 5:7 in portrait or landscape. An explicit override persists when corners move. Each opening can use a portrait/landscape sample with coloured edges and labelled corner glyphs, or an exact accessible PP-013 artwork version. The crop guide shows retained source pixels and what is trimmed; reposition it before testing.

**Test placement** first crops each artwork to its chosen paper ratio, then applies a projective four-corner transform and clips it to that opening. Composition order is room photograph, ordered artwork placements, transparent overlay. Hide editing handles to inspect the actual finished preview. Saving a template version requires a successful test of the exact current name, sources, openings, ratios and crops. Changed settings invalidate that proof. Duplicate/concurrent saves retain one immutable version with its actor, timestamp, renderer identity, source references, placements and preview checksum. Earlier versions retain their original private previews and sources after further edits or archiving. Archive removes a template from active selections; the Archived library and version history remain accessible.

### Storage, limits and recovery

Reuse the PP-013 R2 settings, bucket permissions and browser-upload CORS above; there are no new environment variables. Browser upload signatures still cover server-generated `artwork-staging/` keys only and expire after ten minutes. Validated originals use server-only immutable `mockup-sources/` keys; tested previews use `mockup-previews/`. Keep both prefixes private and outside staging lifecycle expiry. Keep staging expiry at least two days for the 24-hour completion recovery window. Download endpoints proxy bytes through fresh authentication, verify retained checksums and return private/no-store responses rather than signed download URLs. App logging excludes private mockup routes and query values; retain the existing infrastructure guidance for upload-signature and body logging.

Each source is limited to **100 MiB and 100 million pixels**. A template supports **ten openings**. Combined distinct test inputs are limited to **256 MiB**, and previews to a **1600-pixel longest edge / 16 MiB**. These editor limits are independent of Etsy listing limits. One placement test runs per web process at a time; a busy response can be retried. Sharp decoding is bounded and image/storage work runs outside database transactions. [Sharp orientation](https://sharp.pixelplumbing.com/api-operation/#autoorient), [input](https://sharp.pixelplumbing.com/api-input/) and [output](https://sharp.pixelplumbing.com/api-output/) documentation was checked on 2 December 2026.

Source uploads remain visibly incomplete after interruption or validation failure. The original uploader can retry completion for 24 hours. If the upload URL expired before the file arrived, or the recovery window has expired, choose the file again for a fresh upload. Completion uses a six-minute claim and validates the exact retained bytes. Placement tests are bounded synchronous editor requests with persisted results and a fifteen-minute recovery claim. Refresh after a lost response to retrieve the saved proof; retry an abandoned test after its claim expires. A failed replacement/test does not remove earlier saved versions. Batch scene jobs belong to PP-017; this editor does not add another worker command.

### Migration, verification and walkthrough

The additive, already-named migration is `prisma/migrations/20261202110000_mockup_template_editor/migration.sql`. It adds templates, source assets, placement tests, exact artwork references and immutable versions, including database context/immutability guards. Existing artwork originals, print files and approvals are preserved. Stop the dev server before applying it:

```powershell
npm run db:up
npm run db:migrate
npm run dev
```

Releases use `npm run db:migrate:deploy`. No migration name needs to be entered for the committed migration. This implementation's verification did not migrate or reset the persistent development database.

1. Open Studio → Mockup templates, name a three-frame hallway template and create it. Upload the room photograph, then an aligned transparent shadow/frame overlay if available.
2. Add three named openings and mark each inside corner in the indicated order. Choose a portrait T-Rex artwork version for one and the landscape sample for another. Adjust an angled opening's paper-ratio override and crop position; use numeric coordinates or keyboard nudging for precision.
3. Choose Test placement. Inspect the crop and completed scene with handles hidden, including sample edges and overlay shadows, then Save tested template version. Refresh to retrieve version 1.
4. Edit the crop or geometry, retest and save version 2. Reopen at another viewport width and inspect both immutable versions: the original version 1 preview remains unchanged. Try crossed corners or overlapping openings to see the named validation error.
5. A template without an overlay uses the same workflow. Archive a finished template from its editor or library; find its retained versions under Archived. Another workspace, or a revoked Operator's already-open editor, cannot fetch or save it.

The reproducible fixture path needs no live R2 credentials:

```powershell
npm run db:generate
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/mockup*.test.ts
```

Verification on 2 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**323 passed**, none failed or skipped) and `npm run build` passed. Tests use disposable PostgreSQL, real migrations and verified sessions, captured local emails and fixture private storage. The focused suite passed **23 checks**, covering migration preservation, EXIF alignment, true perspective, crop/overlay order, invalid geometry, upload recovery, duplicate/concurrent saves, stale tests, immutable history beyond the recent-upload limit, archiving, isolation and revocation during rendering or after opening an editor.

A production Next/Chrome walkthrough passed **13 checks**, including native uploads, pointer/keyboard/numeric corner editing, three-frame T-Rex/landscape composition, EXIF6 alignment and mismatch correction, retained version 1 after crop changes, an overlay-free version, archive/history, revoked and cross-workspace requests, mobile navigation, and 1280px/360px layouts. There were no browser/runtime errors, horizontal overflow or overlapping PostgreSQL query warnings. Disposable browser, web, storage and database resources were cleaned up. R2 transport was mocked; a live bucket/CORS smoke test still requires deployment credentials.

Changed-file map:

| Area | Files |
| --- | --- |
| Data and permissions | `prisma/schema.prisma`, `prisma/migrations/20261202110000_mockup_template_editor/migration.sql`, `lib/workspaces/access.ts` |
| Geometry, rendering and workflow | `lib/mockups/{geometry,renderer,policy,service,runtime}.ts` |
| Private source/proof storage | `lib/artwork/storage.ts` |
| Library and editor | `app/(seller)/studio/mockup-templates/**`, `app/(seller)/workspaces/[workspaceId]/mockup-templates/**`, `components/mockups/**` |
| APIs | `app/api/workspaces/[workspaceId]/mockup-templates/**` |
| Navigation and logging | `components/seller/{seller-header,seller-navigation,workspace-picker}.tsx`, `next.config.ts` |
| Verification | `tests/mockup*.test.ts`, `tests/helpers/mockup-*`, `README.md` |

## PP-017: Render and approve scene images

Open **Studio → Scene images** in a personal or shared workspace. The personal entry is `/studio/scene-images`; shared context uses `/workspaces/[workspaceId]/scene-images`. Choose an approved PP-015 print, add one or more saved PP-016 room template versions and use Move earlier/later to set display positions. Every frame opening has its own approved-print assignment. Missing assignments and incompatible paper ratios are identified before queuing and validated again on the server. Up to twenty scenes can be submitted together. A 0.5% ratio tolerance accommodates ISO dimensions and output-pixel rounding without recropping the paper.

Owners and active Operators have explicit `scenes:read` and `scenes:render` permissions. Only the workspace owner has `scenes:approve`, following the existing print approval authority. Operators can render, inspect and revise rejected scenes. Reviewer membership or platform Admin status alone grants no scene access. Every page, API, retry, review and private download rechecks current authority; worker claims and completion recheck the queued/retry actor's grant too.

### Exact sources, durable progress and review

Queueing pins the immutable room template version and each opening's exact print approval, master version, print revision, approved full-file render and checksum. Later template edits do not change queued scenes. The existing PP-014 PostgreSQL queue and separate `render:worker` process handle execution, bounded retries, leases and crash recovery. Each selected scene keeps its display position even when jobs finish out of order. Identical sources/settings/renderer reuse one logical output, and request keys prevent double-clicks or uncertain responses from creating duplicate batches or revisions. An exact request can recover its existing records after the original template is archived; fresh selections exclude archived templates.

The worker reads the **approved full print file**, including its existing crop and border. It reuses the PP-016 perspective transform and clipping: room photograph, whole prepared paper inside each four-corner opening, then transparent overlay. The template's sample/artwork crop is not applied a second time to approved paper. Separate frame assignments remain separate. Sources are fetched and checksum-verified outside database transactions; the worker rechecks authority before the immutable output write and final completion. Conditional writes/readback recover an output uploaded before a worker crash without replacing a successful file.

The batch page polls active work and shows a private thumbnail, status, errors, job link and full-image review link for each scene. The review screen shows the pinned room, each print's physical size and border, and the exact output. Use **Inspect at full pixel size**, the scrollable image or **Open full rendered image** to inspect frame edges, borders and apparent size. The image must load and the seller must explicitly confirm inspection before the UI records it. Approval/rejection binds the authenticated actor, server time, exact revision, settings and output checksum. Rejection requires a reason. Existing inspection notes remain visible when another authorised person records the decision.

Only a failed current output can be retried. A rejected scene can be revised by selecting changed approved print files or a different saved template version, creating a fresh version for review at the same display position. Its rejection and original file remain in history; sibling approvals remain intact. Repeated or competing decisions produce one terminal outcome. PP-018 can consume the retained approved output, source references, display order and decision without reconstructing them from browser state.

### Storage and migration

Reuse the PP-013 private R2 environment settings, bucket token and CORS configuration. Scene outputs use the new server-only immutable `scene-images/` prefix; keep it private and outside staging expiry. Browser uploads remain restricted to `artwork-staging/`. Downloads proxy authenticated, checksum-verified bytes with private/no-store headers and recheck access after storage reads. Scene URLs/query values are excluded from Next request logging; keep the existing infrastructure rules for private bodies and signed upload queries.

Scene PNGs have a **2400-pixel maximum longest edge / 32 MiB** output limit and preserve the room photograph's aspect ratio without enlargement. Combined unique source files are limited to **256 MiB**. Approved paper retains PP-015's **200-million-pixel** input limit; room/overlay sources retain PP-016 limits. Start worker concurrency at 1, especially when the same worker also renders large print files, and retain the PP-015 memory guidance. No new credentials or worker service are needed.

The additive, already-named migration is `prisma/migrations/20261202120000_scene_batches/migration.sql`. It adds ordered scene batches/images, immutable revisions and approved-paper assignments, full-image inspections and terminal decisions. Scoped foreign keys and database guards retain the exact sources, jobs and checksums. It extends the existing render-state constraint for bounded scene PNGs while preserving preview/print rules. Stop the dev server and drain old workers before migrating:

```powershell
npm run db:up
npm run db:migrate
```

Release deployments use `npm run db:migrate:deploy`. The migration is already named. Verification used disposable databases; the persistent development database was not migrated or reset.

### Verify one render locally

Use the same local database and private R2 settings for web and worker. Start them in separate terminals:

```powershell
npm run dev
```

```powershell
npm run render:worker
```

For a single bounded polling cycle, use `npm run render:worker -- --once`. Railway uses the existing separate worker service with `npm run render:worker`; the web service starts with `npm run start`.

1. Sign in as the workspace owner. In Studio → Artwork, open a completed master, prepare an 8 × 10 inch 4:5 print with a visible border, generate its crop proof/full file, record the clipping check and approve the exact print. The worker above processes those print jobs too.
2. In Studio → Mockup templates, create a room scene with a 4:5 portrait opening, test it and save an immutable version. For a multi-frame room, give every opening a compatible ratio. Optionally save a second room scene for the two-image journey.
3. Open Studio → Scene images. Choose the approved print as the default, select Add room scene, choose the saved room version and confirm the print in each opening. Add a second scene if desired, set their order and choose Queue scene images. With the worker stopped, refreshing still shows Queued; start the worker to complete them.
4. Open Review full scene image for position 1. Inspect at full pixel size, confirm the frame/border/apparent-size check and approve it. Reject position 2 with a reason. Save a corrected template version, return to its batch, expand Revise this rejected scene, choose the corrected version and render it. The revised image awaits review; position 1 stays approved.
5. Refresh the batch and inspect earlier scene versions. Download the exact approved file, or retry a failed scene independently. Another seller or revoked Operator cannot open its private file or save from an already-open page.

A reproducible fixture path needs no live R2 credentials:

```powershell
npm run db:generate
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/scene*.test.ts
```

Verification on 2 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**344 passed**, none failed or skipped) and `npm run build` passed. The focused suite passed **21 checks** using disposable PostgreSQL, real verified-session APIs, captured local emails, fixture private storage and the existing worker implementation. Coverage includes genuine PP-016 migration preservation/replay/schema consistency, approved-paper crop/border/overlay pixels, multi-opening assignment, two-worker/out-of-order completion, duplicate submissions and decisions, independent revision/history, stale review, failed-only retry, uncertain immutable writes, archive recovery, revoked grants, cross-workspace isolation and private logging.

A production Next/Chrome walkthrough passed **13 checks** with real verified account cookies, native keyboard controls, a separate existing Node worker and mocked private S3 transport. It queued two scenes with the worker stopped, left/refreshed the page, completed them in the worker, compared multi-opening crop/border/overlay bytes, approved the first and rejected/revised the second, preserved an Operator's inspection note during owner approval, recovered concurrent duplicate submissions, retried only a failed output and denied revoked/cross-workspace reads, downloads and decisions. Full-pixel review and 360px/1280px layouts had no horizontal overflow, browser/runtime errors or overlapping PostgreSQL query warnings. Source masters and approved print files stayed unchanged. Disposable browser, web, worker, storage and database resources were cleaned up. No live R2 credentials were used; live bucket permissions/CORS remain a deployment check.

Changed-file map:

| Area | Files |
| --- | --- |
| Data and authority | `prisma/schema.prisma`, `prisma/migrations/20261202120000_scene_batches/migration.sql`, `lib/workspaces/access.ts` |
| Scene workflow and rendering | `lib/scenes/{geometry,settings,policy,service,renderer,runtime}.ts`, `lib/mockups/renderer.ts` |
| Existing queue and private storage | `lib/render-jobs/{policy,service,worker}.ts`, `lib/artwork/storage.ts`, `scripts/render-worker.mjs` |
| Selection, ordered progress and review | `app/(seller)/studio/scene-images/**`, `app/(seller)/workspaces/[workspaceId]/scene-images/**`, `components/scenes/**` |
| APIs | `app/api/workspaces/[workspaceId]/scene-images/**` |
| Navigation, jobs and logging | `components/seller/{seller-header,seller-navigation,workspace-picker}.tsx`, `components/render-jobs/progress.tsx`, workspace job pages, `next.config.ts` |
| Verification | `tests/scene*.test.ts`, `tests/helpers/scene-*`, `README.md` |

## PP-018: Prepare the listing media pack

This slice covers the requested media-pack journey for PRD checklist items **09.05, 09.06 and 09.09**. Open **Studio → Media packs**, a listing's **Prepare listing media pack** link, or an approved scene's **Use approved scene in a media pack** link. Personal navigation starts at `/studio/media-packs`; explicit workspace routes use `/workspaces/[workspaceId]/media-packs` and `/workspaces/[workspaceId]/media-packs/[packId]`.

Choose the listing and destination shop before opening the editor. The existing Listing model has no shop assignment, so each local pack explicitly binds **workspace + listing + shop + Etsy channel**, with one pack for that tuple. Both names stay visible in the editor and preview. An existing tuple opens its saved pack unchanged; a scene selected from PP-017 can be added explicitly if it was not already present. Different shops have separate drafts, uploads, reviews and approval version numbers. Preparing a local pack does not require a verified marketplace connection.

Owners and active Operators have explicit `media:read` and `media:edit` permissions; only the workspace owner has `media:approve`, matching PP-015/017 approval authority. Operators receive only the listing/shop labels needed for this destination, without order totals, credentials or connection details. Reviewer membership or platform Admin status alone grants no media-pack access. Every page, API, review, upload and private file read rechecks current workspace authority.

### Gallery, incomplete drafts and exact hero review

Select approved PP-017 scene versions and privately upload PNG/JPEG detail, option, size-guide, contents-guide or frame-guide images. Each gallery item retains a stable item ID and an immutable scene revision or uploaded-image reference/checksum. Uploaded assets belong to that pack and do not create artificial artwork or listing records. Thumbnails, editable alt text, hero selection, Move earlier/later buttons and pointer dragging operate on the same gallery order. The hero is always first in the buyer-facing preview and saved gallery; other images retain their chosen order.

Incomplete drafts can be saved, including an empty gallery or missing alt text. Product/guide requirements are stored independently from item presence. A framed product requires a size guide; contents/frame guides and other size guides can be designated where applicable. Removing a required guide leaves the draft savable, names the missing guide and blocks server-side approval until it is restored or replaced. Approval also requires an approved room scene, one hero and alt text for every image.

For a personalised product, save the draft, inspect the chosen hero at review size or open its full private image, then confirm that it depicts a **finished personalised example**. The owner records the exact item, source version/checksum, actor, server time and optional note. Changing, clearing or replacing the saved hero breaks review inheritance. Saving A → B → A still needs a new review of A. Alt-text/order changes can retain the review when the immediately preceding draft has the same exact hero. The UI binds its checkbox to the loaded image and requires saving before a review or approval.

Review the gallery in buyer-facing order and explicitly approve it as owner. Each approval stores an immutable snapshot of the listing/destination names and IDs, ordered images and versions, checksums, hero, alt text, applicability requirements, personalised review and approval actor/time. Later edits append a new draft revision; earlier approved versions and their private images remain retrievable. Duplicate/concurrent approval requests retain one version and its original evidence. Snapshot hashes use the exact stored JSON representation, including timestamp strings.

### Exact approved-version lookup and private files

Server callers can retrieve an exact approved pack with:

```ts
const result = await getMediaPackService().lookup(sessionUser, workspaceId, listingId, {
  shopId,
  channel: "etsy",
  version: 1,
});
// result.packId and result.version contain the pinned approved manifest.
```

The authenticated HTTP equivalent is `GET /api/workspaces/{workspaceId}/listings/{listingId}/media-packs?shopId={shopId}&channel=etsy&version=1`. Every destination key and version is required exactly once; there is no fallback to another shop or latest version. A different listing, shop, channel or workspace cannot resolve that pack. The editor's Approved version selector shows its saved gallery and provides the exact lookup link.

Private image routes resolve the item from its pinned draft revision or approved version: `/api/workspaces/{workspaceId}/media-packs/{packId}/revisions/{revision}/items/{itemId}/file` and `/versions/{version}/items/{itemId}/file` under the same pack path. They still resolve the original bytes after an image is removed or replaced in the draft. Reads verify size/checksum and recheck authority after storage access. Responses use the existing authenticated private/no-store proxy, without public or signed download URLs.

### Upload storage, migration and local walkthrough

Reuse the PP-013 private R2 credentials, bucket permissions and browser-upload CORS. Upload capabilities still sign server-generated `artwork-staging/` keys for ten minutes; completed immutable image bytes use the new server-only `listing-media/` prefix. Keep that prefix private and outside staging expiry. Preserve the at-least-two-day staging lifecycle for the 24-hour completion recovery window. Sources accept **PNG/JPEG up to 100 MiB / 100 million pixels**, preserve original bytes and record oriented dimensions/checksums. These are local upload limits, not Etsy publishing limits. The editor supports up to **twenty gallery images**.

Interrupted or invalid uploads stay incomplete and can be retried. The original uploader can retry stored completion for 24 hours; completion uses a six-minute claim, exact-byte validation, immutable conditional write/readback and fresh permission before commit. A failed replacement leaves earlier gallery images available. Media asset IDs cannot be attached to a different pack. Next request logging excludes media-pack and exact listing-lookup paths/queries; retain the existing infrastructure rules for private bodies and presigned upload queries.

The additive, already-named migration is `prisma/migrations/20261202130000_listing_media_packs/migration.sql`. It adds destination-bound packs, immutable draft revisions/items, private assets, exact hero reviews and approved manifests, with scoped foreign keys and database state/immutability guards. Genuine PP-017 scene approvals, render files, templates, print files and masters are preserved. Stop the dev server before applying it:

```powershell
npm run db:up
npm run db:migrate
npm run dev
```

Releases use `npm run db:migrate:deploy`; no migration name needs to be supplied. Verification did not migrate or reset the persistent development database. Media-pack editing/review needs no worker once scenes are approved. To generate missing source scenes, start the existing worker in another terminal with the same database/R2 settings:

```powershell
npm run render:worker
```

Shortest walkthrough from an approved scene:

1. Select **Use approved scene in a media pack**, choose the listing and intended Etsy shop, then **Open media pack**. Confirm both names in the editor. Add a second approved scene if needed.
2. Mark Framed product, upload a PNG/JPEG with Image purpose set to Size guide, then enter alt text for every image. Select the second room scene as hero and move the remaining images using buttons or dragging. Save draft, refresh and compare the gallery preview.
3. Remove the size guide and save. Approval readiness names it and the approval API rejects the incomplete pack. Select its saved private image, add it as a Size guide, enter its alt text and save again.
4. For a personalised product, choose a hero with a finished sample name, save, inspect the displayed hero and record its confirmation. Replacing that source or saving another hero requires a fresh review. Review the gallery checkbox and **Approve media pack**.
5. Edit/save the draft after approval, then inspect approved version 1: its original hero, order, alt text and files remain unchanged. Use Open another shop destination to prepare a separate pack. Its source uploads and approvals remain separate.

Reproducible verification without live R2 credentials:

```powershell
npm run db:generate
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/media*.test.ts
```

Verification on 2 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**361 passed**, none failed or skipped) and `npm run build` passed. The focused suite passed **17 checks**, including genuine PP-017 migration preservation/replay/schema consistency, captured verified sessions, transparent PNG/JPEG orientation and interrupted uploads, required-guide removal/restoration, hero-first order, personalised A → B → A and same-item replacement, concurrent approval, immutable version retrieval, two-shop/cross-workspace/source isolation, revoked in-flight reads and installed Next logging. Disposable PostgreSQL and private storage fixtures were cleaned up; no live email or R2 credentials were used.

A production Next/Chrome walkthrough passed **14 checks** with real verified account cookies, genuine approved PP-017 scenes and mocked private S3 transport. It used native guide/finished-example uploads, selected scene 2 as hero, checked pointer/keyboard ordering and alt text after refresh, removed/restored the required guide, reviewed an actual framed Amelia example, approved version 1, replaced its hero with Nora and required a new review for version 2. The original approved gallery/files remained retrievable. Exact lookup rejected another listing/shop and repeated destination parameters; a second shop opened a separate pack. Operators could edit but not approve; revoked/open-page and other-merchant reads, writes, downloads and lookups were denied. Mobile navigation and 360px/1280px layouts had no overflow, browser/runtime errors or overlapping PostgreSQL query warnings. Approval left the existing pending channel connection and listing draft unchanged. Disposable browser, web, storage and database resources were cleaned up. Live R2 bucket/CORS verification remains a deployment step.

Changed-file map:

| Area | Files |
| --- | --- |
| Data and permissions | `prisma/schema.prisma`, `prisma/migrations/20261202130000_listing_media_packs/migration.sql`, `lib/workspaces/access.ts` |
| Pack workflow and private uploads | `lib/media-packs/{service,policy,runtime,assets}.ts`, `lib/artwork/storage.ts` |
| Listing/shop chooser and editor | `app/(seller)/studio/media-packs/**`, `app/(seller)/workspaces/[workspaceId]/media-packs/**`, `components/media-packs/**` |
| Exact lookup and media APIs | `app/api/workspaces/[workspaceId]/media-packs/**`, `app/api/workspaces/[workspaceId]/listings/[id]/media-packs/route.ts` |
| Entry points/navigation/logging | workspace listing page, `components/scenes/{batch,review}.tsx`, `components/seller/{seller-header,seller-navigation,workspace-picker}.tsx`, `next.config.ts` |
| Verification | `tests/media*.test.ts`, `tests/helpers/media-*`, `README.md` |

## PP-019: Configure personalisation and proof policy

This slice covers PRD checklist items **08.04, 08.05 and 08.06**. Open **Studio → Personalisation templates**, the listing's **Configure personalisation and proof policy** link, or **Configure personalisation from this approved print** in PP-015. Personal navigation starts at `/studio/personalisation-templates`; explicit workspace routes use `/workspaces/[workspaceId]/personalisation-templates` and `/workspaces/[workspaceId]/personalisation-templates/[templateId]`.

Choose the listing and an exact approved PP-015 full print version. Each listing has one template with immutable draft revisions and separately effective approved versions. Reopening an existing template keeps its saved design and policy. The approved paper is the actual cropped/bordered print file; adding preview text leaves that file and its PP-013 master unchanged.

### Buyer text and actual-print preview

Configure the buyer field's label, required/optional status, maximum characters, multiline permission, font, text size/colour, alignment, line height, text-area bounds and overflow rule. Bounds and type sizes use the **approved print's output-pixel grid**, including its existing crop and border. Drag the Text handle, use arrow keys (Shift moves ten pixels), or enter X/Y/width/height numerically. The editor and handle share the same paper aspect ratio at different viewport widths.

Save the draft, then choose **Preview saved sample**. The server normalises samples to NFC and standard line feeds, counts Unicode grapheme characters and separately measures the actual selected font's glyph outlines. Élodie-Rose counts as eleven characters; explicit line breaks are retained when enabled. A character-limit failure has its own field-specific code/message. Text within that limit can still fail its measured width or height, producing a different bounds-overflow message with required and available pixels. The renderer preserves explicit lines instead of automatically wrapping them.

Overflow can **reject** text that does not fit or **shrink** it no smaller than the saved minimum. Shrinking cannot bypass the character limit. Optional empty fields leave the paper without text; unsupported glyphs and control characters produce explicit errors. Invalid samples can be saved for correction, but a successful exact-revision preview is required before submitting approval. Preview errors, fit metrics and a successful private PNG reconstruct from the saved revision after refresh.

The bundled choices are unmodified **Geist Sans Regular and Geist Mono Regular v1.8.1**, distributed under SIL OFL 1.1. See `public/fonts/personalisation/{OFL.txt,SOURCES.txt}` for licence, official pinned sources and full SHA-256 checksums. Font bytes are verified before use. OpenType shaping uses fontkit already bundled in the pinned Next.js dependency; Sharp rasterises the exact glyph paths. Measurement and pixels use those same outlines, without system-font substitution or remote font requests. Submitted snapshots record the full font identity/checksum and renderer version. `next.config.ts` includes these font files in output tracing for deployments. Recheck the focused font/render suite when changing this pinned dependency or font registry.

### One PP-005 decision for design and proof policy

Record whether buyer approval is required, how many proof revisions are included (including zero), and the reminder interval. The reference is explicit: **48 hours after the proof is sent**, for example. These are agreed rules; buyer messaging and production-file generation remain with PP-033.

After inspecting a successful saved preview, choose a named approver, due date and change summary, then **Request design and policy approval**. This creates a real PP-005 ApprovalRequest, linked approval work item, events and owner notification. It appears in **Work → Approvals** and the named person's Home attention exactly once. The review screen shows the immutable submitted print preview, sample, all field settings, all proof-policy terms and the previous saved terms when available. The shared PP-005 decision form approves both together or requests changes with a required reason. Completing an ordinary work item cannot approve it.

The workspace owner is the default merchant approver. Only the owner can authorise a named Reviewer for that request; Operator, ordinary Reviewer or platform Admin status alone grants no decision authority. Owners/Operators edit templates through explicit personalisation permissions. A named Reviewer can read only the authorised submitted revision and its private proof, without source-file access, unrelated drafts or the listing's effective-version timeline. Revocation, reassignment and stale versions are checked again on every request/decision. Existing listing-title approval uniqueness, snapshots and material-title-write behaviour are preserved independently.

Editing a design or policy appends a new draft and supersedes its pending review. The current approved version stays in force until the replacement is approved. Repeated/competing decisions produce one terminal outcome, one task update set and one effective version. Historical reviews keep the **submitted preview ID/file**, even if a later renderer can produce another proof for that same revision.

### Purchase-time rules and later imports

Each accepted version becomes effective at its server-generated approval timestamp. Effective starts strictly advance; clients cannot supply or backdate them. Lookup uses the closed-open interval **[approval time, next approval time)**. It selects by the order line's **purchaseAt**, with an explicit timezone, and treats **importedAt** as informational. A purchase before version 2 approval keeps version 1 even when it is imported after version 2. A purchase exactly at version 2's effective start resolves to version 2.

Server callers use:

```ts
const result = await getPersonalisationService().effectiveForPurchase(sessionUser, workspaceId, listingId, {
  purchaseAt: "2026-12-02T10:00:00Z",
  importedAt: "2026-12-05T15:00:00Z", // optional; does not select the version
});
// result.version is the exact approved design/policy, or null.
// When none existed: result.reason === "no_effective_version".
```

The authenticated HTTP route is `GET /api/workspaces/{workspaceId}/listings/{listingId}/personalisation?purchaseAt={ISO-with-zone}&importedAt={optional-ISO-with-zone}`. Purchase time is required exactly once; timestamps accept up to millisecond precision and reject invalid calendar dates or missing timezones. Pending reviews, newer drafts and current listing status do not replace historical purchase rules. The editor's **Check rules at purchase time** form exercises the same lookup. Current orders have no order-line purchase-time ingestion path, so disposable fixtures demonstrate later imports without adding ingestion infrastructure.

### Private storage, migration and shortest walkthrough

Reuse the PP-013 private R2 settings/bucket token. Successful previews use the new server-only immutable `personalisation-previews/` prefix; keep it private and outside staging expiry. No browser upload capability is issued for that prefix. The source print retains PP-015 limits; previews have a **1600-pixel longest edge / 16 MiB** bound. Rendering runs outside database transactions, permits one active preview per web process, uses a fifteen-minute recovery claim and verifies immutable output readback before marking a proof complete. File endpoints verify checksums and recheck current access after private storage reads. Next logging excludes personalisation paths, samples and purchase-lookup queries.

The additive, already-named migration is `prisma/migrations/20261202140000_personalisation_templates/migration.sql`. It adds templates, immutable revisions, private proofs and effective approved versions, and extends PP-005 with an explicit title/personalisation subject. Scoped FKs and database guards preserve source/preview identity, decision authority and effective dates. Genuine PP-018 media packs and older PP-005 title approvals survive migration/replay; fixtures also verify Prisma schema consistency. Stop the dev server before applying it:

```powershell
npm run db:up
npm run db:migrate
npm run dev
```

Releases use `npm run db:migrate:deploy`; the migration name is already supplied. No additional environment variables, system fonts or worker process are required for personalisation preview/review. The persistent development database was not migrated or reset during verification.

1. Start from an approved nursery print in PP-015 and select **Configure personalisation from this approved print**. Choose its listing and open the template. Set a required Name field, a useful character limit and text area; enable multiple lines when needed.
2. Save and preview Élodie-Rose, then a multiline sample. Inspect accents and placement. Try a name over the character limit, then a within-limit string of wide letters in a narrower area to see the distinct server errors. Adjust using numeric/keyboard controls; restore a fitting sample and preview it.
3. Set one included proof revision and a 48-hour reminder after proof sent. Request approval and use **Work → Approvals** to approve the exact design/policy as owner. Note version 1's effective timestamp.
4. Change placement and the reminder to 72 hours, save/preview and request a new approval. Version 1 remains effective while pending. Approve version 2 and note its effective timestamp.
5. In Check rules at purchase time, enter a purchase before version 2's approval and an import after it: version 1 resolves with its original placement/48-hour policy. A later purchase resolves to version 2. A purchase before the first approval explicitly has no effective version. Refresh and inspect the saved design and approval history.

Reproducible local checks without live R2 credentials:

```powershell
npm run db:generate
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/personalisation*.test.ts
```

Verification on 2 December 2026: `npm run lint`, `npm run typecheck`, `npm test` (**384 passed**, none failed or skipped) and `npm run build` passed. The final Next build and scoped lint also passed after the review-label wording correction. The focused suite passed **23 checks**: real accented/multiline glyph pixels, NFC/graphemes, character-limit vs width/height overflow, bounded shrink, optional text, unsupported fonts/glyphs, PP-005 decisions/tasks/authority and Home attention, pinned preview/font identity, stale/duplicate decisions, precise purchase-time boundaries/later imports/no-version results, named Reviewer scope and revocation, cross-workspace isolation, private logging and genuine migration preservation. Disposable PostgreSQL/private-storage fixtures and captured test emails need no live R2 or messaging credentials.

A production Next/Chrome walkthrough passed **16 checks** with genuine approved print/media fixtures, verified owner/Operator/Reviewer/other-merchant sessions and mocked private S3 transport. It exercised both pinned fonts, real Élodie-Rose and multiline glyphs, distinct limit/fit errors, bounded shrink, numeric placement and native pointer/one-/ten-pixel keyboard movement at 360px/1280px, and saved proof/coordinate agreement after refresh. Native PP-005 Server Actions approved version 1 with one revision/48-hour reminder and then an owner-authorised Reviewer's version 2 with changed placement/72 hours. Purchase-time lookup kept version 1 for an earlier purchase imported later, returned version 2 for a later purchase and explicitly returned no version before the first approval. Reviewer timeline privacy, revoked open-page decisions/private proofs and other-workspace reads/previews/writes/lookups were checked. Original masters, approved paper and the existing PP-018 gallery stayed unchanged. There were no browser/runtime errors, horizontal overflow or overlapping PostgreSQL query warnings. Disposable browser, web, storage, profile and database resources were cleaned up. Live R2 bucket/CORS verification remains a deployment check.

Changed-file map:

| Area | Files |
| --- | --- |
| Data and authority | `prisma/schema.prisma`, `prisma/migrations/20261202140000_personalisation_templates/migration.sql`, `lib/workspaces/access.ts` |
| Design, policy and rendering | `lib/personalisation/{service,policy,runtime,text,renderer}.ts`, `lib/artwork/storage.ts` |
| Shared PP-005 integration | `lib/workspaces/{approvals,home}.ts`, workspace approval pages/actions, `components/seller/approval-forms.tsx` |
| Template routes and editor | `app/(seller)/studio/personalisation-templates/**`, `app/(seller)/workspaces/[workspaceId]/personalisation-templates/**`, `components/personalisation/**` |
| Preview and purchase lookup APIs | `app/api/workspaces/[workspaceId]/personalisation-templates/**`, `app/api/workspaces/[workspaceId]/listings/[id]/personalisation/route.ts` |
| Entry points, fonts and logging | listing page, `components/prints/editor.tsx`, seller navigation/header/picker, `next.config.ts`, `public/fonts/personalisation/**`, `types/**` |
| Verification | `tests/personalisation*.test.ts`, `tests/helpers/personalisation-*`, `README.md` |

## PP-020: Product and variant catalogue

**Products** in the seller menu opens `/products` for the personal entry point and `/workspaces/{workspaceId}/products` for an explicit workspace. Owners and active Operators have explicit `products:read` and `products:edit` grants; Reviewers and platform Admin status alone have neither. Every page and API rechecks the verified account and current workspace authority. Catalogue writes use the same workspace lock as membership revocation.

### Artwork to an exact offered variant

Open a completed master in **Studio > Artwork** and choose **Create product**. Save the product name and Physical or Digital type. The product retains the stable source-artwork link; replacing its master does not rewrite that link. Product type and source artwork stay fixed. The name can change without changing any SKU.

Add each offered combination individually. For example, A4 / Unframed and A3 / Light oak create two rows, not every possible size/frame pairing. Physical variants require a size; an empty frame means Unframed. Finish is optional. Digital variants may have a size or format label but cannot have a physical frame or finish. Server validation returns a specific `field` with each catalogue validation error, and a failed save keeps the form values and other saved variants.

SKUs are trimmed and stored in uppercase, with 1-64 letters, numbers, periods, underscores or hyphens and a letter/number first. Leave SKU blank to generate a `PP-...` identifier. Database uniqueness reserves each SKU across the entire workspace, including retired variants; another workspace can use the same SKU independently. Normalised size/frame/finish combinations are also unique within a product. Stable form request keys recover unchanged retries without creating another product or variant; changing the submitted fields creates a fresh request. Late responses after navigating away do not redirect the seller or reset a later save.

Lifecycle values reuse Draft, Active and Archived; the UI labels Archived **Retired**. Active is a local catalogue state. Retirement is terminal for this slice and retains the SKU, combination, audit events and listing links. There is no delete or SKU-edit action. Products search supports names and exact, case-insensitive SKUs, including retired SKUs. An exact match links directly to the matching variant.

### Existing listing destinations

Product detail shows source artwork and any explicitly linked listing destinations, with an empty state when none exist. To link a listing, choose its variant, existing listing and local shop. The channel is Etsy, matching the current destination convention. Several variants can share one listing/shop destination for the same product; another product cannot claim that destination. All references are validated against the active workspace and protected by scoped database foreign keys. No artificial listing or media pack is created.

A read-only, product-scoped destination page keeps links usable when either a variant is retired or a listing is active/archived. It offers the existing draft editor when the linked listing is still a draft. Linking does not change Etsy credentials, connection metadata or publication. Supplier mappings, pricing and marketplace publishing remain separate.

The authenticated APIs are:

- `GET/POST /api/workspaces/{workspaceId}/products` > list/search or create; search uses `q`, exact `sku` and optional `page`.
- `GET/PATCH /api/workspaces/{workspaceId}/products/{productId}` > retrieve or rename.
- `POST /api/workspaces/{workspaceId}/products/{productId}/variants` > add one declared combination, optionally supplying a SKU and retry `requestKey`.
- `PATCH /api/workspaces/{workspaceId}/products/{productId}/variants/{variantId}` > change lifecycle, using `archived` for retirement.
- `POST /api/workspaces/{workspaceId}/products/{productId}/listings` > link `{variantId,listingId,shopId,channel:"etsy"}`.

All mutations require the configured same origin. Responses are private and uncached. Product paths and SKU search queries are excluded from Next request logging.

### Migration and shortest walkthrough

The additive migration is already named: `prisma/migrations/20261202150000_product_variant_catalogue/migration.sql`. It adds products, exact variants, scoped listing links and catalogue audit events, with database SKU/combination uniqueness and immutable identity guards. Existing listings, shops, artwork, approved prints and previous approval records are retained.

Stop the dev server, then apply committed migrations to the configured local database:

```powershell
npm run db:up
npm run db:migrate
npm run dev
```

Release deployments use `npm run db:migrate:deploy`. No new environment variables, external provider credentials or worker commands are needed for catalogue operations. PP-013's private storage settings remain necessary for the existing artwork upload flow. Verification uses disposable local PostgreSQL and fixture storage and does not migrate or reset the persistent development database.

1. Open a Kingfisher master in Artwork, select **Create product**, name it Kingfisher and choose Physical.
2. Add A4 / Unframed with SKU `KING-A4-UNFRAMED`, then A3 / Light oak with `KING-A3-OAK`. Refresh: only those two combinations appear.
3. Open **Products**, search `king-a3-oak`, follow **Open variant KING-A3-OAK**, then follow the source-artwork link.
4. On product detail, link an existing draft listing and shop to the A3 variant. Retire that variant using Lifecycle > Retired. Search its SKU again and open the preserved listing destination.
5. Create a Digital product from the artwork. Add a digital format with no frame/finish. Try reusing a SKU in this workspace to see the specific error; use the same SKU in a second workspace to verify independent catalogues.

Verification: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` passed. The full suite passed **396 tests**, with zero failures or skips, including **12 focused catalogue checks**. Production compilation and type checking were repeated successfully after the final client fixes. Genuine PP-019 approvals, PP-018 media and their private artwork/print sources survived additive migration, replay and Prisma schema comparison.

The final production Next/Chrome walkthrough passed **19 checks** using verified owner, Operator and other-merchant profiles, disposable PostgreSQL and local private-storage fixtures. It covered explicit physical/digital variants, refresh, rename, exact SKU search and keyboard focus on the matching variant, retirement with retained listing links, workspace isolation, revoked open forms, personal-workspace fallback and keyboard/mobile navigation at 360px plus desktop at 1280px. Real committed saves with lost responses verified unchanged retries, edited payloads and late-response fencing after Back/navigation. No browser/runtime errors, overlapping PostgreSQL query warnings or private credential/URL logs were found. Disposable databases, profiles, storage bytes and web processes were cleaned up. No live provider credentials were needed; the persistent development database remains unchanged.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema, authority and migration | `prisma/schema.prisma`, `prisma/migrations/20261202150000_product_variant_catalogue/migration.sql`, `lib/workspaces/access.ts` |
| Catalogue services, validation and API errors | `lib/products/{service,policy,runtime,http}.ts` |
| Seller routes, forms and listing destinations | `app/(seller)/products/**`, `app/(seller)/workspaces/[workspaceId]/products/**`, `components/products/{forms,variant-focus}.tsx` |
| Protected APIs | `app/api/workspaces/[workspaceId]/products/**` |
| Artwork entry, navigation and logging | artwork detail page, `components/seller/{seller-header,seller-navigation,workspace-picker}.tsx`, `next.config.ts` |
| Regression fixtures and documentation | `tests/products*.test.ts`, `tests/helpers/product-*`, `README.md` |

## PP-021: Supplier capability, samples and mapping

**Suppliers and samples** in the seller menu opens `/suppliers` for the personal entry point or `/workspaces/{workspaceId}/suppliers` in an explicit workspace. Owners and active Operators can record capabilities, samples, inspections and market-specific mappings. Reviewers use their explicitly assigned PP-005 request; membership, intake permission and platform Admin status do not grant supplier-library or sample-photo access.

### Record an exact capability and sample

Add a PrintShrimp option with its supplier reference, exact size/frame/finish, required dimensions in millimetres, minimum PPI, accepted PNG/JPEG formats and maximum file bytes. Record item, delivery and quoted sample costs, supported country codes, delivery/exception terms and the operator-entered or checked supplier source. Verified entries retain the source, date and authenticated person who checked it. Saved specifications are immutable: changed specifications require a replacement option. Withdrawal retains the original option and evidence.

Supported currencies in this slice are GBP, EUR, USD, CAD and AUD. Costs use integer minor units; blank is unrecorded and zero means zero. Sample spend has its own explicit amount and currency. Recorded quotations are not charges. Unknown costs do not turn a technical capability check into a pricing approval; pricing is a separate workflow.

Create a sample record for a physical SKU, an exact approved PP-015 print and a destination market. UK normalises to GB. Request **sample-spend approval** through the existing PP-005 Approvals page. Its immutable snapshot records the option, tested variant, approved file/checksum, market and amount. The merchant owner may explicitly authorise a named Reviewer for that request. Approving this spend leaves production blocked until quality is separately inspected and signed off.

Upload private inspection photos, enter the received sample reference, and assess print quality, paper, frame, packaging and delivery. An unframed sample permits Not applicable for frame; other required checks need an explicit outcome. An inspection keeps its exact photo references and findings. Request **quality sign-off** for a passing inspection after spend approval. A failed inspection can be submitted for requested changes but cannot be signed off. A correction creates a new inspection revision and preserves previous findings/decisions. Quality sign-off covers the exact supplier option and destination; another compatible SKU can use that capability after its own approved file is checked.

Both stages use real PP-005 requests, current authority/version checks, append-only decision history, notifications and linked PP-004 work. Approval tasks may reference a supplier sample without inventing a listing. Ordinary checklist tasks still require their existing related draft. Completing a work item cannot approve spend or sign off quality. Reviewer photo reads are limited to the exact images in their current or decided quality request; a spend assignment never grants later inspection photos.

### Market-specific mapping and one production check

From a physical product variant choose **Supplier mapping and production check**, or open `/workspaces/{workspaceId}/products/{productId}/variants/{variantId}?market=GB`. The market stays in the URL. Choose the exact supplier option and approved print file, inspect the relevant sample evidence, check the candidate and save the market mapping. Incompatible or unsupported choices fail without replacing the existing mapping. Mapping history retains each explicit choice. Digital variants need no print-supplier mapping.

The server-only `getSupplierService().productionEligibility(actor, workspaceId, productId, variantId, {market})` is the common check used by the variant page/API and intended for a future production workflow. It rechecks current workspace permission on every call and returns `productionReady`, `digital`, the current mapping and specific `{code,message,href}` blockers:

- `missing_mapping` - no mapping exists for this exact variant and market.
- `incompatible_specs` - size, frame, finish, source artwork, approved dimensions, format, actual output/source PPI or byte limit does not match.
- `unsupported_market` - the selected option does not support the requested country.
- `missing_signoff` - no passing, explicitly approved quality sample covers this exact option and market.
- `withdrawn_option`, `retired_variant` or `unapproved_print` - the retained choice is no longer eligible.

An optional `candidate:{optionId,printApprovalId}` checks a proposed choice without changing any mapping. Approval pins the existing PP-015 output and checksum; it does not enlarge or re-encode it. Source quality before upscaling and actual output pixels are checked independently of density metadata. A newer master or another market's mapping cannot substitute for the chosen file/destination. Withdrawal immediately blocks affected current mappings while unrelated options and their evidence remain intact. Future execution must call the check again rather than trust a previously displayed ready result.

Authenticated routes:

- `GET/POST /api/workspaces/{workspaceId}/suppliers/options` and `GET/PATCH .../options/{optionId}` (PATCH withdraws with a reason).
- `POST .../options/{optionId}/samples`, `GET .../samples/{sampleId}`.
- `POST .../samples/{sampleId}/spend-approval`, `/inspections` and `/quality-approval`.
- `POST .../samples/{sampleId}/photos` with multipart `file` and stable upload `requestKey`; `GET .../photos/{photoId}` rechecks private access.
- `GET/POST /api/workspaces/{workspaceId}/products/{productId}/variants/{variantId}/supplier-mapping`.
- `GET .../production-eligibility?market=GB`, optionally adding both `optionId` and `printApprovalId` for a candidate.

Mutations require the configured same origin. Requests resolve the actor from the verified session and lock the current workspace alongside revocation. Stable request keys recover option, sample, inspection and photo retries. Repeated saves of the same current market mapping keep its revision; decisions use the existing once-only terminal outcome. Supplier, SKU and private photo routes are excluded from Next request logging.

### Private photos, migration and local walkthrough

Inspection photos reuse PP-013's private `ArtworkStorage` adapter with an immutable `supplier-sample-photos/` prefix. Give the existing R2 server token access to that private prefix. PNG/JPEG originals are fully decoded, limited to **10 MiB / 50 million pixels**, and retained with checksum, dimensions, orientation, uploader and server time. A three-minute claim permits recovery after an interrupted storage write; a completed photo cannot be overwritten. The server verifies stored bytes before completion and rechecks photo authority after reads. Uploads use a bounded authenticated server multipart request, so no new browser R2 CORS rule or signed upload URL is needed. No new environment variables or worker process are required.

The additive, already-named migration is `prisma/migrations/20261202160000_supplier_capability_samples/migration.sql`. It adds suppliers/options, samples, private photos, inspection revisions, market mapping revisions and audit events, extends real PP-005 subjects and allows supplier approval tasks/requests to omit a listing. Existing title/personalisation and ordinary checklist record rules remain enforced. Stop the dev server, then:

```powershell
npm run db:up
npm run db:migrate
npm run dev
```

Releases apply committed SQL using `npm run db:migrate:deploy`. The migration name is already provided. Local verification uses disposable PostgreSQL, fixture storage/photos and captured emails, with no supplier credentials or paid order. The persistent development database is not migrated or reset by verification.

To reproduce the focused fixture journey without live R2 or supplier credentials:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/suppliers*.test.ts
```

1. Begin with a physical Kingfisher A3 / Light oak variant and its real PP-015 approved A3 print. In **Suppliers and samples**, add a clearly labelled fixture option: reference `FIXTURE-A3-OAK`, A3 / Light oak, 297 x 420mm, 300 PPI, PNG, 50 MiB, GBP costs, GB and recorded fixture delivery/exception terms.
2. Open the SKU's supplier mapping page, choose GB, select that option and the approved A3 file, then save. The check identifies missing quality sign-off.
3. On the option create a sample for that SKU/file/GB and request a sample-spend amount. In an owner profile, open **Work > Approvals**, approve the spend and refresh the SKU: production is still blocked.
4. As the Operator upload a private photo, enter the received sample reference, record explicit passing findings and select its photos. Request quality sign-off. As owner, approve it or explicitly authorise the intended Reviewer for that request. Refresh the GB variant page: it is ready.
5. Check US with the same candidate, then try an A4 option for the A3 SKU. Read the specific blockers; return to GB to confirm its mapping remains ready.
6. Withdraw the A3 option with a reason. Refresh the GB variant: it is blocked immediately. Reopen the original inspection and decision to retrieve their evidence; an unrelated signed-off option remains ready.

Verification: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` passed. The full suite passed **412 tests**, with zero failures or skips. Production compilation/type checking and lint were repeated successfully after the final inline-evidence change.

Focused verification passed **16 supplier checks**, covering actual A3/A4 renders, exact sample-spend versus quality decisions, private photo recovery, concurrent mapping, market isolation, withdrawal and revoked authority. Genuine PP-019/PP-020 historical preservation fixtures and their unchanged runtime journeys passed **35 checks** at their original migration boundaries, including replay and clean Prisma schema comparison. Historical snapshots compare every original column rather than treating newly added nullable columns as changed legacy data.

A final production Next/Chrome walkthrough passed **21 checks** with verified Operator, Owner, named Reviewer and other-merchant profiles, local private storage and disposable PostgreSQL. It drove A3 light-oak capability/sample creation, GBP21.50 spend consent, private original-photo checksum/retry, failed packaging review, requested correction, replacement inspection and explicit named quality sign-off. The saved GB mapping passed; US/A4 candidates were denied without replacing it; A3 withdrawal immediately blocked GB while a separately signed-off A4 SKU stayed ready. Exact submitted-photo access, revoked open forms, personal fallback, cross-workspace denial, nullable work links, today's checked date, unsaved findings during photo refresh, keyboard controls and 360px/desktop layout were verified. The mapping editor visibly showed the exact receipt, findings, signer/time and private inspection thumbnail beside the choice. No unexpected browser/server errors, overlapping-query warnings or private credentials/URLs appeared in logs. All browser fixture processes, profiles, bytes and database resources were cleaned up; no live supplier order or credential was used.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema, migration and grants | `prisma/schema.prisma`, `prisma/migrations/20261202160000_supplier_capability_samples/migration.sql`, `lib/workspaces/access.ts` |
| Supplier records, inspection photos and eligibility | `lib/suppliers/{service,policy,runtime,photos,http,pages,display}.ts`, `lib/artwork/storage.ts` |
| Shared approval and work integration | `lib/workspaces/{approvals,tasks,home}.ts`, workspace approval/work pages/actions, `components/seller/approval-forms.tsx` |
| Supplier/variant routes and forms | `app/(seller)/suppliers/**`, `app/(seller)/workspaces/[workspaceId]/suppliers/**`, product detail/variant pages, `components/suppliers/**` |
| Private APIs | `app/api/workspaces/[workspaceId]/suppliers/**`, variant `supplier-mapping` and `production-eligibility` routes |
| Navigation and privacy | seller header/navigation/workspace picker, `next.config.ts` |
| Regression coverage | `tests/suppliers*.test.ts`, `tests/helpers/supplier-*`, `tests/helpers/product-fixtures.ts`, `tests/{products,personalisation,prisma-transactions}.integration.test.ts`, `README.md` |

## PP-022: Collections, sets and bundle contents

**Collections and sets** in the seller menu opens `/collections` for a personal workspace or `/workspaces/{workspaceId}/collections` in an explicit workspace. Owners and active Operators can manage grouping, preview exact variants, save set versions and check eligibility. Reviewers and platform Admin status alone do not grant access. Purchase records and order-line contents are Owner-only; Operator collection/set access does not expose order history.

### Independent collections and sellable sets

Create a named collection and select existing workspace Products. Singles remain ordinary independently sellable products. Collection memberships have their own optimistic revision and request identity. Adding/removing a member or renaming a collection never rewrites a saved set. An existing collection can start a new set editor, with each offered variant selected explicitly by SKU.

A sellable set has its own immutable catalogue SKU and an append-only composition history. Select exact variant SKUs and positive whole-number quantities, preview the contents, and confirm the image/specifications before saving. The preview shows each print image, title, exact size/frame/finish, SKU and quantity. A prominent mixed-variant notice makes an A3 framed print stand out in an otherwise A4 unframed trio without banning intentional mixed sets. Images are explicitly labelled as master artwork; frame/finish are defined by the accompanying variant fields.

Set creation saves the parent, version1 and all components in one transaction; no empty version0 is persisted. A saved edit creates the next version after checking `expectedVersion`; rejected edits leave the earlier name/components usable. Preview-resolved artwork version IDs and the preview hash are sent back on Save, so an intervening master replacement cannot swap the image the seller inspected. Every retained component stores its own title, SKU, specifications, quantity and immutable private artwork-version reference. Up to50 distinct component variants and quantities1-999 are supported. Choose a variant once and use its quantity instead of adding duplicate rows.

Singles and sets share a database-enforced workspace SKU namespace. The additive `CatalogueSku` reservation is backfilled for all existing active and retired variants; database triggers reserve new single/set SKUs atomically. A collision between a single and a set, including concurrent attempts, has one winner. Retirement keeps the SKU reserved. Another workspace can use the same text independently. Existing **Products** SKU search identifies an exact set SKU and links to its set detail; normal single-SKU lookup remains unchanged.

### Purchase snapshots and fresh eligibility

There was no order-line ingestion model before PP022. The new server operation is:

```ts
getCollectionService().recordPurchase(actor, workspaceId, setId, {
  version, market, quantity, purchaseAt, requestKey, orderId, externalLineRef,
})
```

The caller must be the verified workspace Owner and name an existing scoped Order. `purchaseAt` requires a real calendar timestamp with a UTC offset. The applicable set version is the latest version effective at that purchase time; a mismatched supplied version is rejected. `resolveAtPurchase(...)` is the Owner-only read lookup, returning an explicit null version if none existed then. Delayed fixture ingestion resolves the original composition rather than today's latest version.

The operation rechecks current component eligibility before recording a new line, then atomically retains the set SKU/version, ordered set quantity, component SKUs, quantities per set and total component quantities in an immutable snapshot. Stable request keys and order/external-line identity recover the original record on retries, including after later set edits. Reading an existing line never substitutes current collection members, current set contents or a newer artwork master, and remains possible after retirement. Payment and marketplace ingestion are outside this operation.

For a local end-to-end walkthrough, an Owner can use **Record test purchase** on set detail. It selects an existing local Shop and records an explicitly `local_test` Order plus its line atomically at server time. It makes no payment/provider call and does not inflate Home's real order count. Operators cannot invoke this operation or read its order data.

`getCollectionService().eligibility(actor, workspaceId, setId, {version, market})` is the common server check for the exact retained composition. It identifies missing/retired components by snapshot SKU and links to the live variant when available. Each physical component calls PP021's existing transaction-level production check, including its current mapping, destination, requirements, approved print and sample sign-off/withdrawal state. Its mapped approved print must also reference the exact artwork version pinned in the saved set. Digital components skip physical supplier requirements. One failing component blocks the set, with per-SKU reasons and actionable links. All checks run under the same workspace transaction/authority lock, without nested transactions or cached ready flags.

Activating a set requires the current version, an explicit market and the same fresh eligibility gate. Purchases run that gate again. Retired sets cannot be activated or sold anew. No marketplace publishing or external production call is made by these records; a future release must call the check when it executes. Historical order-line reads remain independent of current readiness.

### Private images, endpoints and migration

Component thumbnails reuse the exact PP013 private version-file route, including its before/after-read authority checks, length/checksum verification and no-store response. `next/image` stays unoptimized so no public image-optimizer cache bypasses private access. No new file bytes, storage prefix, environment variables or worker command are required. Existing PP013 private-storage configuration is needed for live artwork; automated fixture storage requires no R2 credentials.

Routes follow the established workspace convention:

- `/workspaces/{workspaceId}/collections` and `/{collectionId}` - grouping and membership.
- `/workspaces/{workspaceId}/collections/sets/new`, `/sets/{setId}` and `/sets/{setId}/versions/{version}` - preview/editor, current contents and immutable history.
- `/workspaces/{workspaceId}/collections/purchases/{lineId}` - Owner-only recorded purchase contents.

The authenticated API root is `/api/workspaces/{workspaceId}/collections`:

- `GET/POST /` and `GET/PATCH /{collectionId}` list/create or retrieve/revise memberships.
- `GET/POST /sets`, `POST /sets/preview`, `GET/PATCH /sets/{setId}` and `GET /sets/{setId}/versions/{version}` manage exact compositions.
- `GET /sets/{setId}/eligibility?version=1&market=GB` returns live per-component blockers.
- `PATCH /sets/{setId}/status` changes local status; Active also requires `version` and `market`.
- `POST /sets/{setId}/purchases` records the Owner's local test purchase; `POST /sets/{setId}/order-lines` calls the future existing-order capture operation.
- `GET /order-lines/{lineId}` retrieves the immutable Owner-only snapshot; `GET /sets/{setId}/resolve-at-purchase?purchaseAt={ISO-with-offset}` resolves historical composition.

Mutations require the configured same origin and a freshly verified session. New explicit `collections:read`, `collections:edit` and Owner-only `sets:purchase` permissions apply on every page/action/API; revocation blocks already-open forms and fresh image requests. Shared form transport preserves unchanged request identities, generates new identities for edited payloads and ignores late responses after navigation. Private collection/SKU/line queries are excluded from Next logs.

The additive migration is already named: `prisma/migrations/20261202170000_collections_sets/migration.sql`. It adds collections/memberships, set versions/components, shared SKU reservations, order lines and audit events; existing singles, supplier records, approved files and private evidence remain intact. It extends the Order status check with `local_test` and adds scoped order-line keys. Stop the dev server, then:

```powershell
npm run db:up
npm run db:migrate
npm run dev
```

Release deployments apply committed SQL with `npm run db:migrate:deploy`; no migration-name prompt is needed. Verification uses disposable data and never migrates/resets the persistent development database. To reproduce just the fixture journey without live storage or supplier credentials:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/collections*.test.ts
```

### Shortest trio walkthrough

1. Start with four singles (Fern, Olive, Eucalyptus and Wildflower), each with the exact A4 unframed SKU, approved print and valid GB supplier mapping. Create **Botanical Prints**, selecting all four Products.
2. Open the collection and **Create a set from these products**. Name it Botanical Trio, set SKU `BOT-TRIO`, select Fern/Olive/Eucalyptus with quantity1 each, preview the images/specifications and save. Try an A3 framed SKU in preview to see the mixed-variant notice.
3. In an Owner profile, record one GB test purchase against a local shop. Its line shows version1 and the original three component SKUs.
4. Remove Eucalyptus from collection membership and refresh the set: version1 still contains it. **Revise this set**, replace it with Wildflower and change a quantity to2. Preview and save version2.
5. Record another test purchase. It contains version2; reopen the first purchase to confirm its original three SKUs/quantities are unchanged.
6. Retire a component and run the set's GB sale/release check. The blocker identifies its SKU and links to the variant; a new purchase is rejected and earlier purchase contents remain readable.

Verification: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` passed. The full suite passed **429 tests**, with zero failures or skips. All verification used disposable local data; the persistent development database remains unchanged.

Focused verification passed **17 checks** with four real PP020 Botanical singles and actual PP015/PP021-ready print files/sign-offs, not manufactured ready flags. Coverage includes independent grouping, old selected collection variants beyond200, exact private previews, A3 framed differences, invalid quantities, empty-set rollback, single/set SKU races, V1/V2 quantities, effective-time boundaries/late order capture, owner-only order data, retirement and revoked in-flight images. A real pending Order stayed counted1 while a local_test purchase raised raw Orders to2 and Home stayed1. Genuine PP021 preservation/replay/schema comparison and earlier PP020/PP021 migration fixtures passed at their original boundaries using old-column catalogue seeding before the new SKU registry exists.

The final production Next/Chrome journey passed **18 checks**, using verified Owner, Operator and other-merchant profiles, local private storage and disposable PostgreSQL. It drove four singles/two trios, the A3 framed preview notice, invalid quantity/foreign-art/foreign-component denials, preview followed by master replacement with Save still pinning v1 bytes, collection changes preserving saved contents, V1 purchase and a V2 Wildflower replacement with quantity2. The old two-set V1 purchase retained totals[2,2,2] while the later one-set V2 line recorded[1,1,2]. Owner-only order controls, valid open-form revocation/personal fallback, private files, component/set retirement, keyboard navigation and 360px/desktop layout passed. Five screenshots were visually inspected. No unexpected browser/server errors, overlapping-query warnings or private URL/credential logs appeared. All fixture data, profiles, bytes and processes were cleaned; no live provider credentials or paid order were needed.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema, migration and authority | `prisma/schema.prisma`, `prisma/migrations/20261202170000_collections_sets/migration.sql`, `lib/workspaces/access.ts` |
| Composition, snapshots and catalogue SKUs | `lib/collections/{service,policy,runtime,http,pages}.ts`, `lib/products/service.ts`, PP021 transaction eligibility export in `lib/suppliers/service.ts` |
| Seller UI/routes | `app/(seller)/collections/**`, `app/(seller)/workspaces/[workspaceId]/collections/**`, `components/collections/**`, Products SKU-match page |
| APIs | `app/api/workspaces/[workspaceId]/collections/**` |
| Navigation, shared forms and local-test totals | seller header/navigation/picker, `components/seller/use-workspace-save.ts`, `components/suppliers/shared.tsx`, `lib/workspaces/home.ts`, `next.config.ts` |
| Regression fixtures/docs | `tests/collections*.test.ts`, `tests/helpers/collection-*`, historical product/supplier fixture helpers, `README.md` |

## PP-023: Prices, contribution and discount limits

**Pricing and margins** opens `/pricing` for a personal workspace, or `/workspaces/{workspaceId}/pricing` in an explicit workspace. Each product variant links directly to its SKU and market pricing form. Owners and active Operators can read and edit proposals. Operators request Owner approval; only the Owner can explicitly authorise a named Reviewer for that exact PP-005 request. Reviewer membership and platform Admin status alone grant no catalogue pricing access. Named Reviewers see only their assigned immutable approval snapshot. Purchase-time lookups and retained sale quote snapshots are Owner-only.

### Figures, sources and calculations

All money is stored as integer minor units; percentages are integer basis points. GBP, EUR, USD, CAD and AUD are supported without automatic currency conversion. **Blank is unknown; zero is an explicit known amount.** Incomplete drafts can be saved, but missing required inputs block submission and approval and identify the affected SKU.

A pricing revision retains the product/variant identity, market, chosen money inputs, source reference, captured PP-021 mapping/option costs and time, fee assumptions, calculated contribution, limits, target and requested effective time. Physical costs default from the exact SKU/market supplier mapping. **Refresh recorded supplier costs** loads that quote. Select **Operator assumption / estimate** to use different costs or deliberately leave one unknown, and record why. A quote in a different currency stays unknown until supplied in the chosen currency. A digital variant records explicit zero physical production and shipping costs. The source/reference is required for every submitted fee/cost assumption, including zero fee assumptions; no rates are claimed to be current marketplace rates.

Contribution = net item revenue + buyer delivery - production - supplier shipping - selling fees - other costs. Discounts and production/listing/other costs are per unit. A proposed discount greater than the original item price is invalid. Transaction and payment percentages use the explicitly selected net-item or net-item-plus-delivery basis. The fixed payment fee is per order. Target contribution is shown for comparison; it adds no implicit approval authority.

The mixed-basket preview loads exact saved revisions server-side, for one currency and destination market. Set the order's buyer delivery and fixed payment fee once; they replace each line's standalone order assumptions. Buyer delivery is allocated to physical lines when present; an all-digital basket allocates its explicit delivery assumption across digital lines. Quantity multiplies per-unit costs. A shared supplier shipment is opt-in using an identical group key and equal known quoted shipping amounts; otherwise shipping stays per unit. Integer largest-remainder allocation and percentage-fee rounding make every line sum to the basket total. A basket preview does not approve any price or authorise a sale.

Illustrative GBP example (not verified provider fees):

| Line | Item | Discount | Buyer delivery | Production | Supplier shipping | Selling fees | Contribution |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Physical print | 20.00 | 2.00 | 3.00 | 7.00 | 4.00 | 1.00 | 9.00 |
| Digital download | 5.00 | 0.00 | 0.00 | 0.00 | 0.00 | 1.00 | 4.00 |
| Basket | 25.00 | 2.00 | 3.00 | 7.00 | 4.00 | 2.00 | 13.00 |

Use a per-unit listing/selling fee of 1.00 and explicit zero percentage/fixed/other fees for this fixture. In the basket, buyer delivery is 3.00 and the one order fixed fee is 0.00.

### Limits and exact decisions

The floor is the **net unit item price after discount, excluding buyer delivery**. Maximum discount is a percentage of the original undiscounted unit price. Equality passes both checks. A crossed floor or cap requires a saved exception request reason and an actual PP-005 decision on that exact pricing revision. The approver must enter a reason and choose **Approve pricing and exact exception**. Direct requests enforce the same constraints. Ordinary task completion cannot approve a price.

Requests create one PP-004 review task, appear in Approvals and Home, and record actor/time/history through PP-005. Retry and competing decisions create one terminal decision and one approved version. Revocation is rechecked inside the write transaction. Saving a replacement proposal supersedes a pending review; an earlier approved version remains effective until the replacement takes effect. A new proposal cannot inherit an exception.

Approved versions are immutable. Effective time is the later of requested start and server decision time, so approval never backdates a price. This slice requires successive approved/scheduled versions to start strictly after the previous approved/scheduled version; cancelling or rearranging an already approved schedule is not supported. The server identifies an invalid schedule rather than silently moving it. `effectiveForPurchase` resolves the latest approved version with `effectiveAt <= purchaseAt` and explicitly returns `version: null` when none existed. Its retained inputs do not depend on today's supplier costs or fee assumptions. Owner-only `recordSaleSnapshot` retains those purchase-time figures and quantity immutably for future order integration; it creates no payment or order. Future purchase timestamps may be previewed but cannot be recorded as an occurred sale.

### Migration and local verification

The additive migration is already named: `20261202180000_pricing_contribution`. It adds pricing profiles, immutable proposal revisions, approved effective versions, immutable sale quote snapshots and a nullable PP-005 pricing reference. Scoped foreign keys, revision/idempotency uniqueness and SQL guards protect exact decisions and retained history. It preserves PP-022 catalogue, set and order-line records. No environment variables or live supplier credentials are added.

Apply committed migrations to the intended local database, then start the app:

```powershell
npm run db:up
npm run db:migrate:deploy
npm run dev
```

`db:migrate:deploy` uses the configured `DATABASE_URL`; ensure it points at the intended local database. The committed migration needs no migration-name prompt. Verification uses disposable local PostgreSQL, captured authentication emails and local private storage, never the persistent development database:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/pricing*.test.ts
npm run lint
npm run typecheck
npm test
npm run build
```

### Shortest print walkthrough

1. Open an existing physical SKU from **Products**, select **Pricing and margins for this SKU and market**, use market `GB` and currency `GBP`. Refresh its recorded supplier quote, or choose an operator assumption with an illustrative source reference.
2. Enter item price20, discount2, buyer delivery3, production7, shipping4, listing/selling fee1 and the other fees/costs0. Enter target9, floor18 and maximum discount10%. Save: contribution is9 and both boundary rules pass. Refresh to inspect the retained proposal and source.
3. In the Owner profile, submit the saved revision with a due date and summary. Open the linked PP-005 review and approve it. An Operator can request the Owner's decision in a second browser profile. Open **Approved version1** to retrieve its exact figures.
4. Save a digital SKU at5 with selling fee1, known-zero fulfilment and other fees0. In **Mixed-basket preview**, add both saved revisions with quantity1, order delivery3 and fixed fee0. The lines show9 and4; total13. Clear physical shipping in an assumption revision: it saves as Incomplete, names the SKU and cannot be submitted for approval.
5. Lower net item price below18 or increase the discount above10%. Record an exact exception request reason and submit. An authorised approver must record a decision reason. Changing the proposal invalidates that pending request.
6. Approve a future-dated replacement. In the Owner's **Purchase-time pricing lookup**, try one instant before its effective time and the exact effective time. The former resolves the earlier version, the latter the replacement. Open approved version1 after later cost edits to confirm its figures are unchanged.

Verification: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` passed. The final-source production build also passed after the UI review fixes. The full suite passed **460 tests**, with zero failures, cancellations or skips; focused PP-023 verification passed **31 checks**. All verification used disposable data and captured test emails. The persistent development database was not migrated or reset.

The final production Next/Chrome journey passed **17 checks** with verified Owner, Operator, named Reviewer and other-merchant profiles. It created saved physical9/digital4 pricing and the basket13 through the real UI; checked quantities and once-only order charges; approved exact versions; retained a two-unit15 quote after refresh; and approved a reasoned future exception without losing timestamp milliseconds. UK-to-GB reopening, a USD query preserving an existing GBP profile, Owner200/other-merchant403 exact-version API calls, open-form revocation, private history isolation, native keyboard navigation and 360px/desktop layout passed. Seven screenshots were inspected. No browser exceptions, production server errors, overlapping-query warnings or credential/signed-URL log leaks occurred. Temporary PostgreSQL, private storage, browser profiles and processes were cleaned up. The fixtures use illustrative fees and require no live supplier credentials or paid order.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema and migration | `prisma/schema.prisma`, `prisma/migrations/20261202180000_pricing_contribution/migration.sql` |
| Money, sources and history | `lib/pricing/{calculations,policy,service,runtime,http}.ts` |
| Permissions, PP-005 decisions and Home | `lib/workspaces/{access,approvals,home}.ts` |
| Seller editor and basket | `components/pricing/**`, `app/(seller)/pricing/**`, `app/(seller)/workspaces/[workspaceId]/pricing/**` |
| Navigation, variant and review links | seller header/navigation/picker, product/variant pages, approval pages/actions/forms, `next.config.ts` |
| Authenticated APIs | `app/api/workspaces/[workspaceId]/pricing/**` |
| Verification and migration fixtures | `tests/pricing*.test.ts`, `tests/helpers/pricing*`, historical collection fixture compatibility, `README.md` |

## PP-064: Supplier connection and fulfilment ownership

**Connections** opens `/connections` for the personal workspace or `/workspaces/{workspaceId}/connections` for an explicit workspace. Open a saved shop's **PrintShrimp connection and fulfilment** page; the existing shop Connections screen links there too. One encrypted PrintShrimp account is reused across shops in that workspace. Assignment, submission responsibility, payment responsibility, payment mode, observed Etsy forwarding and manual fallback are saved separately for each shop.

This feature reuses the existing `manage` permission: the verified workspace Owner manages credentials, routing and payment evidence. Operator/Reviewer membership and platform Admin status alone do not grant account access, spending authority or permission to clear release holds. Naming an Operator as fallback records responsibility; it grants no credential or payment access. An inactive fallback produces a reassignment hold and its historical name remains readable to the Owner.

### Documented supplier capabilities and limits

The official [API reference](https://printshrimp.com/blogs/ai-agents/api-reference), [access guide](https://printshrimp.com/blogs/ai-agents/get-access) and [Etsy guide](https://printshrimp.com/blogs/ai-agents/sell-on-etsy) were checked on 2 December 2026 (reference updated 19 October 2026). The adapter verifies a key only with `GET https://api.printshrimp.com/functions/v1/api-get-pricing?country=GB` and its documented JSON response. A successful check proves pricing-read access. Order creation is recorded separately as a documented full-account-key permission; no order call is used to exercise it.

The documented API exposes no account-identity, permission-introspection, wallet-balance, payment-setting or integration-routing endpoint. The supplier identifier is therefore explicitly **merchant recorded**, and provider funding remains **Unverified**. Manual funding/routing evidence is labelled separately with actor, external-check time, server-recorded time, reference and expiry. PrintShrimp has no sandbox. Automated verification uses fixtures; live credential verification needs the merchant's real key. This ticket makes no order, wallet top-up or payment request.

PrintShrimp's wallet auto-pay is account-wide. Per-shop responsibilities stay independent, while the newest external auto-pay observation applies to every shop sharing that account. Opposite observations at the same check time produce a conflict hold. A newer observation is never erased by unassigning a shop, changing its settings or allowing that observation to expire; expiry requires a fresh check instead of falling back to an older favourable report.

### Release decision and evidence

`createSupplierConnectionService(...).release(actor, workspaceId, shopId)` is the authorised, fresh server operation used by the page/API and available to future order-release code. It resolves the current actor and workspace grant, assignment, readable encrypted credential, latest connection outcome, check age, required permission evidence, responsibilities, active fallback, exact routing confirmation, payment mode, shared auto-pay observation and funding proof. `evaluateSupplierRelease` contains the shared hold composition; it is a policy function, not an authorisation bypass. Future order execution must call the fresh operation at release time rather than cache an earlier eligible result.

The response includes `eligible`, every active hold/reason/link, the fallback owner, funding evidence source and account auto-pay observation. Credential, routing, funding and fallback holds are independent. There is no generic clear-hold endpoint. Resolving one condition leaves every other active condition in place.

Direct Etsy forwarding always blocks DoodleFleet submission. Unknown or conflicting routing also blocks it. Saving **DoodleFleet submits** alone cannot authorise submission: the Owner must save the actual external observation and separately confirm that exact saved routing with evidence. Settings and proof revisions prevent stale forms or duplicate retries from replacing a later failure. Replacing or disconnecting the credential advances its generation and invalidates previous shop confirmations; append-only events retain the history.

A credential check lasts at most 24 hours. Every attempted check is retained beside the last successful check; any unsuccessful latest check blocks submission, including a transient failure. Missing or unreadable deployment encryption also adds a hold. An expired 90-second operation claim cannot commit a late successful response after newer activity.

For the live API, wallet or payment readiness is resolved manually. The Owner checks Settings > Payment and Settings > Order Automation externally, supplies a non-sensitive reference and a confirmation valid for at most 24 hours after the external check. Wallet mode requires observed wallet auto-pay **on**; manual mode requires it **off** and a confirmed manual payment process. A known provider funding failure outranks a manual note. Provider-verified wallet funding, when supplied by an explicitly injected test/future-capability adapter, still does not prove auto-pay or authorise the manual process.

Holds are recomputed from retained facts rather than represented as fabricated draft-listing tasks. PP-004 currently requires a valid draft/approval/brief record; this shop/account decision has its own responsibility and evidence record. The named fallback and each hold's **Resolve this hold** link identify the manual next action.

### Storage, migration and environment

The additive migration is already named `20261202190000_supplier_fulfilment_ownership`. It adds workspace-scoped `supplier_account_connections`, shop-scoped `supplier_shop_fulfilment` and append-only `supplier_connection_events`. Composite foreign keys prevent cross-workspace assignment; revision and credential-generation guards preserve ownership and history. Existing PP-023 approved prices/sale figures, PP-022 set purchases, PP-021 sample evidence and PP-011 shop settings remain unchanged.

Set a separate, stable 32-byte base64 `PRINTSHRIMP_CREDENTIAL_ENCRYPTION_KEY` in the intended server environment. `.env.example` documents it. Credentials are AES-256-GCM encrypted with a separate envelope and authenticated context binding workspace, account and credential generation. They never appear in DTOs, events or status text. Secret-looking values in public evidence/reference fields are rejected. There is no `NEXT_PUBLIC_` key or production fixture switch.

Apply the committed migration to the intended local database, then start:

```powershell
npm run db:up
npm run db:migrate:deploy
npm run dev
```

`db:migrate:deploy` uses the configured `DATABASE_URL` and needs no migration-name prompt. Verification never migrates or resets the persistent development database. Reproduce the fixture checks without live supplier credentials:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/supplier-connections*.test.ts
npm run lint
npm run typecheck
npm test
npm run build
```

### Disposable browser demo without merchant credentials

```powershell
npm run build
npm run demo:supplier-connections -- --port 3100
```

Open the printed loopback URL in a private browser window. Sign in with the public fixture login `supplier-demo-owner@example.test` / `DoodleFleetDemo123!`. The private-key input accepts the deliberately fake value `psk_live_FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF` (32 uppercase F characters after the prefix). It is fixture data, not a supplier credential. No real API key is needed or accepted by this fixture.

The demo creates two shops in a disposable local database and captures authentication emails. Its child-only preload intercepts the fixed documented supplier read, blocks every supplier write/other endpoint, and clears live email/Google/Etsy/R2 settings. Production code has no fixture switch. In the demo terminal, enter `credentials-failed`, `permission-failed`, `unavailable`, `rate-limited` or `healthy` to change the next check; use the page to record a separate failed funding resolution. Enter `quit` or press Ctrl+C to stop the web server and remove the temporary database/state. The existing local database is not used. Reproduce the automatic two-shop smoke journey with `npm run demo:supplier-connections -- --smoke`.

### Shortest two-shop walkthrough

1. Save two local Etsy shops, then open **Connections** and shop A's **PrintShrimp connection and fulfilment** page. Connect the account once. Review its merchant-recorded identifier, checked pricing permission, documented full-key permission and last successful check. Connecting alone assigns neither shop.
2. Assign that account to shop A. Record who submits/pays, select wallet, name the fallback and record **Etsy forwards directly** with direct forwarding **active**. Save, confirm the external routing and add current funding evidence. DoodleFleet remains blocked for duplicate-routing prevention.
3. Open shop B through **Connections and other shops**. Assign the same account, choose **DoodleFleet submits**, record direct forwarding **inactive** only after checking externally, save and confirm the exact route. Add short-lived wallet/auto-pay evidence. Only shop B becomes eligible.
4. Record a failed funding resolution for shop B. In the fixtures, also make the credential check fail. Both holds and the fallback are visible. Restore a successful credential check: the funding hold remains. Record fresh external funding evidence: shop B becomes eligible; shop A still uses direct fulfilment. Refresh both shops to verify their independent routing records.
5. To inspect manual mode, save that mode for shop B, check that account auto-pay is off externally, reconfirm routing and record its manual payment process. The changed shared auto-pay observation can block a wallet-mode shop; it does not rewrite that other shop's saved settings.

Verification passed: `npm run lint`, `npm run typecheck`, `npm test` and `npm run build`. The full suite passes **484 tests**, with zero failures, cancellations or skips; focused PP-064 checks pass **24/24**, including the final historical replay assertions. The initial broad logging matcher was narrowed so the existing Etsy screen keeps its earlier logging behaviour while the new private supplier routes remain excluded.

The final production Next/Chrome journey passed **15 checks** (nine functional/runtime and six viewport checks), with five screenshots inspected. It drove one account shared by two shops; direct Etsy versus DoodleFleet ownership; unknown/conflicting routing; external funding evidence while provider status stays Unverified; independent credential/funding holds; retained last-success time; refresh; direct-request isolation; revoked fallback; native keyboard operation; and 360px/desktop layout. No browser exceptions, production errors, overlapping-query warnings or supplier/vault-key logs occurred. The committed `--smoke` demo also passed through authenticated HTML/API routes, checked for key/envelope leakage and asserted zero orders and marketplace-connection records. All disposable services, profiles and data were cleaned up. The persistent development database was not migrated or reset.

Live supplier verification was not run because no merchant API key was supplied. Account identity, wallet balance, payment configuration and forwarding cannot be verified through the published endpoints; the UI preserves those limitations rather than fabricating supplier confirmation. The live adapter makes only the documented read-only pricing call.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema and named migration | `prisma/schema.prisma`, `prisma/migrations/20261202190000_supplier_fulfilment_ownership/migration.sql` |
| Provider, encryption and release policy | `lib/supplier-connections/{provider,config,crypto,policy,holds,service,runtime,commands,http}.ts` |
| Seller routes and forms | `app/(seller)/connections/**`, `app/(seller)/workspaces/[workspaceId]/connections/**`, `app/(seller)/workspaces/[workspaceId]/shops/[shopId]/connections/**`, `components/supplier-connections/**` |
| Authenticated APIs | `app/api/workspaces/[workspaceId]/shops/[shopId]/supplier-connection/**` |
| Navigation and deployment settings | seller header/navigation/picker, `next.config.ts`, `.env.example` |
| Disposable UI demo | `scripts/demo-supplier-connections.mjs`, `scripts/helpers/printshrimp-demo-preload.mjs`, `package.json` |
| Regression fixtures and documentation | `tests/supplier-connections*.test.ts`, `tests/helpers/supplier-connection-*`, `README.md` |

## PP-024: Listing library and draft editor

**Your listings** now opens the active workspace's searchable library at `/workspaces/[workspaceId]/listings`; `/listings` opens the personal workspace where available. Title search and shop, channel and completeness filters remain in the URL. The default view includes existing title-only dashboard drafts. The existing Home anchors and title-only create action continue to work. A saved result opens the same listing ID in its editor, with Details, Variants and prices, Media and a private saved buyer-facing preview.

The editor stores additional state beside the existing `Listing`, rather than creating a second listing. Linking a product preserves the listing's ID, title, owner and title-approval history. Existing PP-020 product/listing associations can be resumed without a write during GET. Historical associations retain their original product; use a separate draft for another product. Product detail has a **Create listing draft from this product** entry. Incomplete drafts can be saved, and each section identifies its missing inputs. Completeness describes local preparation, not permission to publish.

Copy and price edits belong to this listing. The product supplies a restorable title; the current product model has no source description or tags, so those fields are clearly listing-specific. Saving a changed title uses the existing PP-005 version/supersession path. A product rename does not silently rewrite listings. Variant selections pin exact approved PP-023 prices for the selected market and currency. A price override is the item price **before** the source's recorded discount; the preview shows both and the resulting buyer price. PP-023 floor/discount checks run on the server. An override outside the limits can be saved as incomplete, but cannot inherit a different proposal's exception: prepare and approve the exact proposal through Pricing and margins. Restoring a source changes only this draft. A newly effective source revision flags a retained old selection for review instead of silently repricing it.

Approved galleries must match the exact listing, shop and channel. The chosen PP-018 version supplies the hero, gallery order and alt text. A changed destination or a changed shop channel makes an old gallery ineligible; it is omitted from the saved preview and its listing-bound image URLs stop working. Private image URLs identify the exact media version and checksum, and cannot return replacement bytes under an older reference. PP-018 currently supports Etsy; Shopify and WooCommerce drafts can be saved incomplete without pretending their galleries have approval. No marketplace connection is needed to save or preview. These operations make no marketplace API calls.

Owners and current operators may edit drafts; Reviewers may inspect authorised draft copy, selected retail variants and the attached approved gallery. Reviewer responses omit source pricing, cost/fee/limit data, catalogue choices and private source-artwork links. Non-drafts are read-only for the owner and unavailable through this library to delegated draft-only members. Every page, API and private-image request rechecks workspace authority; image delivery rechecks after storage returns. Optimistic editor/title versions prevent stale forms from overwriting another writer, and unchanged retries retain their request identity.

### Migration and local verification

The additive migration is already named `20261202200000_listing_library_editor`. It adds one-to-one `listing_editor_states`, workspace-scoped references, database validation and an approved-media scope index. It does not duplicate or rewrite existing listings. It also prevents the older PP-020 link writer from contradicting an editor's chosen product. The migration regression starts with genuine PP-064 data and pre-existing dashboard/linked listings, applies the new migration and checks the resulting schema and retained records.

With the intended local database configured, apply the checked-in migration without generating another migration name:

```bash
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

The persistent development database was not migrated or reset during implementation. Automated verification uses disposable PostgreSQL, captured email and the local PP-013 private-storage fixture. Focused checks can be reproduced with:

```bash
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/listing-assessment.test.ts tests/listing-editor-migration.test.ts tests/listing-editor.integration.test.ts tests/listing-editor-logging.test.ts
```

Shortest seller walkthrough:

1. From `/dashboard`, save a title-only **T-Rex** draft, then open **Your listings**, search for it and open its editor. Note its listing ID.
2. Link an existing artwork product and select **CosyHousePrints / Etsy**. Save, refresh and verify the same ID and original title. Add a description and tags. The editor identifies the remaining gaps.
3. In **Variants and prices**, choose the offered variants and their applicable approved prices. Enter a listing item-price override within its approved limits. In **Details**, change the listing title; save. Product and price source records remain unchanged.
4. Use **Prepare or approve media for this listing** to approve its PP-018 pack for this exact shop, then select that version in **Media** and save. Open **Saved buyer-facing preview** to see the saved title, description, hero-first gallery, variants and prices. Refresh or reopen the draft to verify persistence.
5. Change to another shop and save. The draft remains available, **Media** explains the ineligible gallery, and the saved preview no longer displays the previous shop's images. A second profile in another workspace cannot find, open, save or retrieve its files.

The PP-024 implementation and verification files are:

| Area | Files |
| --- | --- |
| Schema and migration | `prisma/schema.prisma`, `prisma/migrations/20261202200000_listing_library_editor/migration.sql` |
| Listing state, sources, assessment and private delivery | `lib/listings/{policy,service,sources,assessment,runtime,http,links}.ts` |
| Library, editor and saved preview | `app/(seller)/listings/page.tsx`, `app/(seller)/workspaces/[workspaceId]/listings/**`, `components/listings/{forms,presentation}.tsx` |
| Authenticated APIs | `app/api/workspaces/[workspaceId]/listing-library/**` |
| Seller entry points and compatibility | seller header/navigation/picker/Home, product detail, `lib/products/service.ts`, `next.config.ts` |
| Regression coverage | `tests/listing-assessment.test.ts`, `tests/listing-editor*.test.ts`, `tests/helpers/listing-editor-*` |

Verification: `npm run lint`, `npm run typecheck`, `npm test` and the final-source `npm run build` all passed. The full suite passed **514 tests**, with zero failures, cancellations or skips. PP-024 adds **30 focused checks**, including genuine migration preservation, stale/concurrent saves, legacy-writer compatibility, exact media retrieval, price-rule boundaries, workspace isolation and revoked access. The final legacy-writer conflict assertion was also rerun successfully against the narrow HTTP 409 translation.

The production Next/Chrome journey passed **22 checks**, including **11 viewport checks** at 360px and 1280px. Ten screenshots were captured and six were visually inspected. It exercised dashboard identity, product-based creation, URL filters through refresh/Clear/Back, saved copy and price overrides, hero-first private images, unsaved-form exclusion, source/sibling isolation, destination replacement, Reviewer restrictions, a revoked open form and keyboard navigation. There were no browser errors, overlapping-query warnings or private-credential/signed-URL logs. Etsy and PrintShrimp clients were blocked throughout. All disposable database, server, browser and fixture-storage services were cleaned up; no live marketplace verification was needed for this local-only workflow.

## PP-025: Reusable listing profiles

**Listing profiles** is available in the seller navigation at `/listing-profiles` and in each authorised workspace at `/workspaces/[workspaceId]/listing-profiles`. Owners and current Operators can create named profiles, save immutable revisions, inspect their history and see the drafts to which their fields were applied. Profiles reuse PP-024's canonical listing records and draft permissions. Reviewers, unrelated sellers and platform Admins without a workspace grant cannot use these routes or APIs.

The author explicitly chooses which of **description, tags, channel, market and currency** the profile contains. Omitted fields remain absent from the snapshot. Included empty strings and empty tag lists remain visible as blank values but are always skipped during application; they cannot clear a draft. Titles, product/shop links, SKUs, variants, prices, images, ownership and status are protected and are not profile fields. Tags use an explicit whole-list replacement in the exact displayed order, rather than an implicit merge.

Every editable listing has **Compare and apply a listing profile**. This opens `/workspaces/[workspaceId]/listings/[listingId]/profiles`, showing the latest saved draft beside the exact current profile version. No changes are selected by default. The seller chooses individual changed, nonblank fields and confirms them. Opening a comparison or cancelling it writes nothing. The server accepts only the selected field names and resolves their values from the immutable version; proposed values or protected fields submitted directly are rejected. Saving or applying profiles makes no marketplace API calls.

Profile detail also offers **Start draft and compare this profile**. It creates the usual PP-024 draft first, then opens a comparison without applying anything automatically. Existing and legacy title-only drafts use the same preview/application path. Selecting channel, market or currency can make retained prices or media ineligible; the editor identifies those gaps, and the original price/media references remain intact. Description-only application does not pin newly effective prices, change variants or synchronise catalogue links.

Revising a profile never updates its users automatically. **Drafts using this profile** records the latest applied version separately for each field. Reapplying only tags from version 2 still shows a description applied from version 1. These records describe applications, not a live binding: local draft edits stay intact until the seller compares the latest saved values and confirms a replacement. Each application retains its selected fields, exact before/after values, version, actor and server timestamp. Previous profile snapshots and application evidence are immutable. Stale draft/profile comparisons are rejected, and repeated or concurrent identical confirmations retain one application.

### Migration and local walkthrough

The additive migration is already named `20261202210000_listing_profiles`. It adds `listing_profiles`, immutable `listing_profile_versions` and append-only `listing_profile_applications`, with workspace-scoped references and database guards. Existing PP-024 rows are retained unchanged. A narrow guard update allows selective copy/settings updates on a sparse legacy editor that subsequently gained a PP-020 catalogue link, while keeping its unselected raw product/variant/media state unchanged. Earlier migration files are untouched.

With the intended local database configured:

```bash
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

No new environment variables or worker are required. Implementation checks use disposable PostgreSQL and fixture private storage; the persistent development database was not migrated or reset. The focused regression command is:

```bash
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/listing-profiles-logging.test.ts tests/listing-profiles-migration.test.ts tests/listing-profiles.integration.test.ts
```

Shortest local journey:

1. Open **Listing profiles**, choose **Create listing profile** and name it **Botanical wall prints**. Check **Include description** and **Include tags**, enter the reusable values, then choose **Create profile**.
2. Open the existing **Kingfisher** draft through **Your listings** and choose **Compare and apply a listing profile**. Select Botanical wall prints, compare it, check only **Apply description** and confirm. Refresh: the description changes while the draft ID, tags, SKU, price and gallery remain intact.
3. Reopen the comparison and select tags to inspect the exact resulting list. Choose **Cancel** to leave the saved draft unchanged. Alternatively, start a new draft from the profile and confirm selected fields only after reviewing its comparison.
4. Edit Kingfisher's description locally in PP-024. Revise the profile and save a new version. Its affected-drafts view identifies Kingfisher and its earlier applied fields. Open **Compare latest profile with this draft**: the locally edited wording appears as the current value. Confirm only the replacements wanted; other drafts remain unchanged. An included blank value is visibly disabled and skipped.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema and named migration | `prisma/schema.prisma`, `prisma/migrations/20261202210000_listing_profiles/migration.sql` |
| Profile validation, versioning, comparison and application | `lib/listing-profiles/{policy,service,runtime,http}.ts` |
| Canonical legacy-state reuse | `lib/listings/service.ts` transaction/state helper exports |
| Seller pages | `app/(seller)/listing-profiles/page.tsx`, `app/(seller)/workspaces/[workspaceId]/listing-profiles/**`, `app/(seller)/workspaces/[workspaceId]/listings/[listingId]/profiles/page.tsx` |
| Authenticated APIs | `app/api/workspaces/[workspaceId]/listing-profiles/**`, `app/api/workspaces/[workspaceId]/listing-library/[listingId]/profiles/**` |
| Profile forms and history | `components/listing-profiles/{forms,presentation}.tsx` |
| Entry points and private logging | existing listing creation page/forms/links, seller header/navigation/picker, `next.config.ts` |
| Regression coverage | `tests/listing-profiles*.test.ts`, `tests/helpers/listing-profile-*` |

Verification: `npm run lint`, `npm run typecheck` and the final-source `npm run build` all passed. The relevant Node test run passed **87 tests**, with zero failures, cancellations or skips: PP-025's **19 new focused checks**, PP-024's 30 checks, and the related seller API, workspace-access, title-approval and workspace-migration regressions. The full repository suite was not rerun for this slice. Genuine PP-024 draft rows, overrides, approved prices and private media survive the additive migration, replay and Prisma schema comparison.

The production Next/Chrome journey passed **20 checks**, including **8 viewport checks** at 360px and 1280px. Eight screenshots were captured and six were visually inspected. It covered description-only application with protected references retained, cancellation, profile-to-new-draft comparison without automatic application, legacy drafts, skipped blank values, exact tag replacement, per-field version tracking, latest local wording, explicit reapplication, sibling isolation, direct-request boundaries and a revoked open form. No browser errors, provider calls, credential/signed-URL logs or overlapping-query warnings occurred. Disposable database, server, browser and private-storage fixtures were cleaned up. No live marketplace verification was required for this local workflow.

## PP-026: Channel validation and listing sign-off

An editable draft now offers **Review for publication** at `/workspaces/[workspaceId]/listings/[listingId]/publication`. The review reuses PP-024's saved effective copy, destination, selected variants, approved prices, listing-specific overrides and approved media. The shop and channel appear above the buyer-facing preview. Unsaved form values are excluded. Incomplete drafts remain saveable; **Channel review details** in the Details tab stores the additional category, provenance, stock and delivery references separately from the canonical PP-024 editor state.

Blocking results name the affected field, explain the correction and open the exact editor tab/control with keyboard focus. Missing shop delivery/processing values link to the selected shop's authoritative PP-011 setup controls, which the owner manages. The focus helper scopes itself to the active page so Next's retained hidden routes cannot receive focus. Channel requirements, DoodleFleet conventions and advisory SEO suggestions are labelled separately. Optional tags and image-resolution suggestions do not become blocking errors merely because PP-024's generic local-completeness view recommends them.

### Versioned rule sources and scope

The first supported rule set is **`etsy-listing-review`, version `2026-12-02.1`**, checked on 2 December 2026. This is DoodleFleet's version of the saved rules, not an invented Etsy release number. Each sign-off retains the complete rule-set metadata, source links, validation result and rendered snapshot. Unsupported channels remain blocked for sign-off.

| Official source | Checks or recorded requirement |
| --- | --- |
| [Etsy: How to Create a Listing](https://help.etsy.com/hc/en-us/articles/115015628707-How-to-Create-a-Listing) | Title length, current 20-photo limit, product type and listing fields; title clarity is advisory. |
| [Etsy: Tags](https://help.etsy.com/hc/en-us/articles/360000336307-How-to-Use-Tags-to-Get-Found-in-Search) and [Open API reference](https://developers.etsy.com/documentation/reference/#operation/createDraftListing) | At most 13 tags, 20 characters per tag, documented title/tag character constraints and required provenance/quantity fields. |
| [Etsy Listings Tutorial](https://developers.etsy.com/documentation/tutorials/listings/) | Physical shipping and processing/readiness references; active listings need images; digital file handling differs from physical shipping. |
| [Etsy: Attributes](https://help.etsy.com/hc/en-us/articles/115014502508-How-to-Use-Attributes-When-Listing-an-Item) and [taxonomy properties](https://developers.etsy.com/documentation/reference/#operation/getPropertiesByTaxonomyId) | Category-dependent required properties; their actual values require current keyed taxonomy data. |
| [Etsy Listing Image Requirements](https://www.etsy.com/legal/policy/listing-image-requirements/253962679005) | Seller records the basis/evidence for actual product photographs, authorised stock-photo POD mockups or digital previews. |
| [Etsy image recommendations](https://help.etsy.com/hc/en-us/articles/115015663347-Requirements-and-Best-Practices-for-Images-in-Your-Etsy-Shop) | Recommended 2000-pixel image dimensions are advisory. |
| [Etsy variations](https://help.etsy.com/hc/en-us/articles/115015664047-How-to-Add-Variations-to-Your-Listings) and [third-variation tutorial](https://developers.etsy.com/documentation/tutorials/third-variation/) | Current variation limits and the prohibition on digital variations. |
| [Open API updateListing](https://developers.etsy.com/documentation/reference/#operation/updateListing) | Conditional physical return-policy requirements and digital delivery-file requirements, including made-to-order handling. |

The validator does **not** invent a Prints category ID or claim to have fetched category-specific required attributes. Category/profile IDs are checked for positive numeric format, not live existence or ownership. The seller records the category name, applicable attribute values, check reference and confirmation. Image-policy evidence and any return-policy exemption are also explicitly seller-reported; the sales market is never treated as proof of the shop's location. These checks and their limits remain visible on the review and in the retained snapshot. Instant-download listings stay blocked because this editor has no approved delivery-file association; made-to-order digital handling follows the documented exception. No provider credentials are needed for this local workflow, and review/sign-off make zero marketplace calls.

DoodleFleet conventions require eligible local product/media/pricing sources, a positive effective sale price, completed seller evidence and recorded physical-shop delivery/processing details. They are identified as local conventions rather than attributed to Etsy. Current Etsy taxonomy metadata, profile ownership/validity and merchant evidence still require verification before an actual publishing workflow.

### Exact owner consent and retained history

Only the workspace owner may confirm sign-off. Operators may prepare and validate drafts; Reviewer and platform Admin status alone grants no sign-off authority. Confirmation rechecks the current grant, applicable rules and effective saved listing. A stale price/copy/media/destination preview returns a conflict naming what changed and requires the updated preview to be reviewed and confirmed. Client-submitted snapshots are used only to explain differences; approval always uses fresh server values.

The atomic decision reuses PP-005's approval, event, linked task and owner-notification records, with subject `listing_publication`. Generic title/approval endpoints cannot bypass this validation. The retained snapshot pins the reviewed shop/channel, rule-set version, copy, prices, variants, hero and gallery versions/checksums. Material changes require fresh sign-off; unchanged saves and bookkeeping revision increments do not invalidate consent. Earlier decisions and their private image bytes remain retrievable through **Publication sign-off history** and Work → Approvals. Approval records local consent and leaves the listing's draft status and marketplace connection unchanged.

### Migration and local walkthrough

The additive migration is already named `20261202220000_listing_publication_signoff`. It adds separate `listing_publication_settings` and immutable `listing_publication_signoffs`, and extends the existing PP-005 subject guards. Prior Listing/editor/approval scalar shapes and earlier migration files are retained. The migration regression starts from genuine PP-025 records and checks row preservation, replay and Prisma schema agreement.

```bash
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

The persistent development database was not migrated or reset during implementation. For focused disposable verification:

```bash
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/listing-publication-logging.test.ts tests/listing-publication-migration.test.ts tests/listing-publication.integration.test.ts
```

1. Open a physical **Kingfisher** draft with its product, destination, approved prices and media selected. Record the shop's delivery destinations and processing estimate in Shop setup.
2. In Details → **Channel review details**, enter the actual category/provenance/evidence, quantity, processing and return-policy references, and image-policy basis. Leave **Who made it?** and **Etsy shipping profile reference** unanswered; save and choose **Review for publication**.
3. Activate each error's **Fix** link. It opens Details and focuses the relevant control. Fill the two values, save, return to review and revalidate. Advisory SEO suggestions remain visible without preventing sign-off.
4. As owner, inspect the saved preview and destination, check the review confirmation and choose **Sign off this listing**. Refresh and open the exact approved snapshot.
5. In another tab, change a listing price. The older preview cannot approve it and identifies **Variants or prices** as changed. Review the updated listing before confirming. Select a newly approved media version with another hero: the current draft needs fresh sign-off while the earlier snapshot still retrieves its original images.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema and migration | `prisma/schema.prisma`, `prisma/migrations/20261202220000_listing_publication_signoff/migration.sql` |
| Rules, snapshots, validation and private history | `lib/listing-publication/{rules,policy,service,runtime,http}.ts` |
| Canonical preview and PP-005 reuse | `lib/listings/service.ts`, `lib/workspaces/approvals.ts` |
| Review and retained snapshot pages | `app/(seller)/workspaces/[workspaceId]/listings/[listingId]/publication/**` |
| Authenticated APIs | `app/api/workspaces/[workspaceId]/listing-library/[listingId]/publication/**` |
| Editor controls, focus and forms | `components/listing-publication/**`, `components/listings/{forms,presentation,field-focus}.tsx`, existing listing detail page |
| Existing navigation destinations | approval history/review pages, selected-shop setup page |
| Regression coverage | `tests/listing-publication*.test.ts`, `tests/helpers/listing-publication-*` |

Verification: `npm run lint`, `npm run typecheck` and the final-source `npm run build` all passed. The relevant Node test run passed **153 tests**, with zero failures, cancellations or skips. It covers PP-026's **14 new focused checks**, PP-024/PP-025, shop setup, seller/workspace access and the related title, pricing, personalisation and supplier approval flows. The final publication integration run also passed **12/12** after the advancing-clock and field-focus assertions were added. The full repository suite was not rerun for this slice. Migration preservation, replay and Prisma schema comparison passed against genuine PP-025 data.

Production Next/Chrome verification passed **26 checks**, including **10 viewport checks** at 360px and 1280px. Ten screenshots were captured and six were visually inspected. It verified keyboard focus through both missing-field links, advisory-compatible owner sign-off and refresh, the reviewed destination, hero replacement with retained original image checksums, stale price-tab rejection and updated confirmation, destination isolation, non-owner denial, direct foreign/Reviewer/Admin boundaries and a revoked open settings form. No browser errors, marketplace calls, credential/signed-URL logs or overlapping-query warnings occurred. All disposable database, web, browser and private-storage services were cleaned up. Live keyed-taxonomy/profile validation was not run; its absence is explicit in the rule-set scope and seller evidence, and no guessed provider metadata is presented as verified.

## PP-027 — Import and match existing Etsy listings

Open **Your listings → Import from Etsy** in the active workspace. The workspace owner selects a connected shop, fetches a retained preview and confirms individual reviewed decisions. The shop name and verified Etsy identity remain visible throughout. Operators can read retained links for drafts they may edit and run the supplier eligibility check; importing and changing external links require the owner. Reviewer, platform Admin or another workspace's membership grants no import access.

### Read-only source and explicit matching

The importer uses Etsy's official [shop listing](https://developers.etsy.com/documentation/reference/#operation/getListingsByShop) and [listing inventory](https://developers.etsy.com/documentation/reference/#operation/getListingInventory) read endpoints. It walks every page of active, inactive, sold-out, draft and expired listings, then fetches each inventory. A variation identity is inventory `products[].product_id`, not an offering ID. Titles are display copy, never matching evidence. Importing makes no Etsy writes, supplier submissions or approval decisions. Existing OAuth token exchange/refresh remains server-side.

Existing external shop/listing/variation identities take precedence over current SKUs. Otherwise exact workspace SKUs propose a product and destination-compatible local listing. Multiple products, repeated variation SKUs, several possible local drafts or a set SKU require an explicit human choice or Skip. The preview shows the evidence and each variation's proposed target. A legacy listing with no SKU can become an incomplete local draft with unmapped variations; no artificial variation identifier is created when inventory is unavailable.

Fetching writes only immutable import staging records. Confirmation saves one atomic, idempotent receipt per row and preserves an existing listing's ID, status, owner and saved title, description, tags, prices and media. New imports create canonical local drafts. Reopen a partly confirmed batch to resume remaining rows; rerunning an import reuses permanent external identities. Unique database constraints prevent duplicate links, and source ordering prevents an older preview from replacing newer confirmed inventory. Product edits through the existing catalogue/editor paths cannot contradict a retained import identity. Skip creates no local listing or variation link.

The reader fails clearly rather than returning a truncated snapshot when its safety budget is exceeded: 20,000 listings, 10,000 inventory products per listing, 16 MiB per provider response and 128 MiB across the fetch. The existing local editor supports at most 200 distinct mapped variants per listing; additional external variations can be retained explicitly as unmapped. Provider requests are sequential, bounded by a timeout and reauthorised before each page/inventory call. An interrupted or rate-limited fetch can be retried without mutating the catalogue.

### Consent, mapping review and production holds

The existing identity-only `shops_r` connection remains valid for its original purpose. Imports additionally need `listings_r`. Set `ETSY_APP_APPROVED_SCOPES` to include that scope **only when it is covered by the deployment's actual Etsy approval**, then reconnect the selected shop so the merchant grants it. Requested scopes are bound to the original encrypted PKCE attempt; changing environment configuration cannot upgrade an earlier consent. See Etsy's [authentication documentation](https://developers.etsy.com/documentation/essentials/authentication/). Existing PP-012 app-access and connection-health gates still apply.

The library and editor link to **Etsy listing and variation mappings**. That screen retains external IDs and exact local SKUs, names unresolved variations and offers **Review saved Etsy mappings** without another provider fetch. The import-specific production eligibility operation resolves the exact external variation and requested market, then calls PP-021's existing supplier check. Missing mappings, uncertain product type, retired variants, absent sample sign-off, withdrawn options and other supplier blockers remain holds. Catalogue matching never clears them. Read retained links and local review pages without live Etsy credentials; a new provider fetch or confirmed relink rechecks the current connection.

### Migration and reproducible fixture walkthrough

The additive migration is already named `20261202230000_etsy_listing_import`. It adds separate import batches/items and permanent external listing/variation links, with workspace identities, uniqueness, immutable receipts and database guards. Existing Listing, listing-editor and OAuth-attempt scalar columns are retained. Migration verification preserves genuine PP-026 data, checks replay and compares the resulting schema with Prisma. The persistent development database was not migrated or reset.

Apply the committed migration without an interactive name prompt:

```bash
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

Run the complete service-level fixture journey without live Etsy, R2 or email credentials:

```bash
npm run demo:etsy-imports -- --smoke
```

It creates disposable PostgreSQL/private-storage data and a real encrypted fixture connection, fetches paginated GET-only responses, matches Kingfisher's two variants without changing its local draft, skips an ambiguity, resumes an interrupted batch, imports an unmapped legacy listing and proves its supplier hold. It repeats the import, checks foreign-workspace denial and removes its data. It does not expose a fixture web server or change the configured development database.

For the seller UI, use an owner profile with a verified, listing-read-enabled shop:

1. Open **Your listings → Import from Etsy**, select the shop and choose **Fetch Etsy listings for preview**. Inspect the source title, IDs, variation SKUs and proposed local target.
2. Confirm the Kingfisher Match after reviewing both variations. Open its saved local listing: its original ID and local edits remain intact.
3. Choose a target and every variation explicitly for a Conflict, or choose Skip. Choose Create for a legacy listing, leaving unknown variants unmapped.
4. Return to the library, open the legacy listing's mapping review and choose **Check supplier fulfilment** for GB. Resolve the identified catalogue/supplier records separately; importing alone cannot release fulfilment.
5. Return to the saved preview after a partial confirmation or fetch another preview. Confirmed rows retain their receipts and repeat imports retain one external identity per listing/variation.

Live own-shop verification requires the approved Etsy app, registered PP-012 callback and merchant consent. Start from a verified shop, reconnect for `listings_r` where necessary, fetch and inspect a preview, and explicitly confirm a selected match. No live provider call was made during fixture verification; live merchant credentials and consent remain an operator step.

Changed-file map:

| Area | Files |
| --- | --- |
| Schema and migration | `prisma/schema.prisma`, `prisma/migrations/20261202230000_etsy_listing_import/migration.sql` |
| Read-only Etsy reader and bound scopes | `lib/etsy/import-provider.ts`, `lib/etsy/{config,connections,provider}.ts`, `.env.example` |
| Matching, receipts and supplier eligibility | `lib/etsy-imports/{policy,matching,service,runtime,http}.ts`, `lib/listings/http.ts` |
| Seller pages and local mapping review | `app/(seller)/workspaces/[workspaceId]/etsy-imports/**`, `app/(seller)/workspaces/[workspaceId]/listings/[listingId]/etsy/**`, existing listing-library page |
| Authenticated APIs | `app/api/workspaces/[workspaceId]/etsy-imports/**`, `app/api/workspaces/[workspaceId]/listing-library/[listingId]/etsy/**` |
| Forms, retained links and navigation | `components/etsy-imports/**`, `components/listings/presentation.tsx`, `components/seller/seller-header.tsx`, `next.config.ts` |
| Fixture and regression coverage | `scripts/demo-etsy-imports.mjs`, `package.json`, `tests/etsy-import*.test.ts`, `tests/helpers/etsy-import-*` |

Verification: final-source `npm run lint`, `npm run typecheck` and `npm run build` passed. The related Node regression run passed **167 tests** covering imports, Etsy connections, listing editors/profiles/sign-off, products, suppliers and workspace guards. After the final cross-writer identity checks were added, the final import integration run passed **17/17**, including a 4,900-variation confirmation/retry and canonical-product conflicts. Migration preservation, replay and Prisma schema comparison passed. The fixture walkthrough above passed and cleaned up its disposable data. The full repository suite was not rerun.

Production Next/Chrome verification passed **22 checks** with seven screenshots, keyboard operation and 360px/1280px layouts. It exercised paginated preview without catalogue mutation, preserved draft edits, explicit conflict/skip, partial resume, legacy holds, repeat imports, revoked/foreign access, a new fetch after browser Back and a transient retry retaining its original request key. Import verification recorded **61 GET requests and zero POST/PUT/PATCH/DELETE requests** to the fixture provider. There were no browser errors. Disposable database, browser, server and private-storage services were cleaned up. Live Etsy verification remains unrun and requires actual merchant consent and app approval.

## PP-028 — Publish one approved Etsy listing

Open a listing with current PP-026 owner sign-off and choose **Publish to Etsy**, from either the editor or its sign-off page. The confirmation screen shows the local and verified Etsy shop, exact approved revision, retained hero/gallery, each SKU's effective price and currency, and the allocation of the approved total quantity. Opening it performs no publishing operation. Explicit confirmation queues a durable job; Work → Jobs and alerts → **Etsy publishing queue** reconstructs progress after refresh or browser closure.

Only the current verified workspace owner can confirm, inspect or resume a publication. The server rechecks current owner authority, destination, PP-012 connection and the exact current sign-off when queuing and before each worker operation. Operator, Reviewer, platform Admin and foreign-workspace access do not confer publication authority. Changed prices, copy, variants, media or destination require fresh sign-off. Ordinary task completion grants no publication permission.

### Provider sequence and supported content

API sources were checked on 2 December 2026. The implementation follows Etsy's official [listing tutorial](https://developers.etsy.com/documentation/tutorials/listings/) and API reference: [createDraftListing](https://developers.etsy.com/documentation/reference/#operation/createDraftListing), [updateListing](https://developers.etsy.com/documentation/reference/#operation/updateListing), [updateListingInventory](https://developers.etsy.com/documentation/reference/#operation/updateListingInventory) and [uploadListingImage](https://developers.etsy.com/documentation/reference/#operation/uploadListingImage). It checks the authorised shop/currency and current category properties, creates or reuses a remote **draft**, saves its ID, writes reviewed copy/properties, exact SKU inventory/prices and private approved image bytes, then activates the draft. Readback must confirm the approved content, inventory, gallery identities/order/alt text and Etsy state `active` before local publication becomes successful. Etsy's image API does not expose the checksum of original uploaded bytes: the worker verifies the private source checksum locally and verifies Etsy image IDs/order after upload, without claiming a provider checksum proof.

This slice publishes physical prints. Size and combined frame/finish become Etsy's two custom variation axes (513/514). Only explicitly offered combinations are sent. The approved quantity is a listing total: divide it across the approved SKU order, distributing any remainder to the first SKUs; the screen shows each resulting quantity before confirmation. Fewer units than offered variants is blocked. The translator version and exact write plan are pinned to the job. Automatic renewal is disabled. Currency must match the authorised shop.

Category notes remain evidence. Publishing category values needs a reviewed JSON array in **Channel review details → Category-specific values**, for example `[{"propertyId":"123","values":["Example"],"valueIds":["456"]}]`, using actual Etsy taxonomy identifiers and applicable scale IDs. Use `[]` only when the verified category has no required attributes. The worker checks required properties against current Etsy taxonomy; missing/unsupported values stop before creation. Existing prose notes are not silently sent or discarded as provider attributes. Change the saved values and obtain fresh sign-off. Numeric shipping, readiness and applicable return-policy references must be valid for the shop; provider rejection is retained in the job. Digital delivery files and the current Etsy personalisation contract are not modeled by this publishing slice, so those listings receive explicit blockers rather than incomplete publication.

Final attribute readback permits the exact approved static values and any returned modeled variation values only when they match the verified approved inventory. An extra unreviewed category attribute holds the draft before activation. Etsy's [official support guidance](https://github.com/etsy/open-api/discussions/1378) explains that listing properties can also include variation-linked IDs; those are checked against the complete approved custom-value union rather than mistaken for unrelated static attributes.

Etsy documents a standard USD $0.20 listing fee when publishing; the exact account charge is unknown here and may depend on tax, conversion and account arrangements. The owner acknowledges this before confirming. See [Etsy Fee Basics](https://help.etsy.com/hc/en-us/articles/360035902374-Etsy-Fee-Basics?segment=selling). All automated checks below use fixtures and cannot incur a fee.

Publishing additionally needs `listings_w`, alongside `shops_r` and `listings_r`. Record it in `ETSY_APP_APPROVED_SCOPES` only when covered by the deployment's actual Etsy app approval, then reconnect the merchant's exact shop for explicit consent. Existing read-only tokens and earlier PKCE attempts cannot inherit write access from an environment change. Credentials stay encrypted/server-side. The PP-012 owned operation lease serialises credential use and rechecks authority before each request.

### Durable outcomes and safe recovery

Each listing/destination/sign-off has one durable job. Concurrent confirmations recover it. Per-image receipts, phase, external ID/URL, events and successful sync time survive restarts. A saved remote draft is distinct from a local draft and from an Etsy-confirmed live listing. A PP-027 external link is reused. A remote listing already active or otherwise outside draft state is shown and held for the separate PP-029 update workflow; this feature does not overwrite a live listing.

The worker records a create attempt and remote baseline **before** sending creation. It saves the returned Etsy ID immediately. After an interrupted response or uncertain creation, it performs read-only reconciliation and never sends a second create request. Exact reviewed create fields, shop, time and the baseline narrow candidate evidence; a similar title is insufficient. Etsy supplies no create idempotency key, so a single exact candidate still requires the owner to inspect it and choose **Use this existing Etsy draft**. Multiple candidates, incomplete evidence or no confirmed identity stay on hold with an explanation. The seller can choose **Check remote outcome again** without creating another listing.

Known remote drafts resume inventory/media/activation against the saved ID. Definitive rejections and transient errors retain useful state, with bounded automatic attempts and explicit retry. For an uncertain image response, explicit owner retry overwrites only that approved gallery rank and retains completed sibling receipts. An owner can reconfirm a renewed connection only for the same verified Etsy shop; the retained remote ID is preserved. Leases prevent two workers from owning the same step; abandoned claims recover after expiry. Final activation is followed by read-only verification, and an uncertain activation resumes by checking the same remote listing first. Drafts, approved source media and earlier approvals remain retained. Publication does not clear any supplier-production hold.

### Migration, worker and fixture walkthrough

The additive migration is already named `20261203000000_etsy_listing_publishing`. It adds publication jobs, image receipts and events and extends external-identity guards for verified publication. No interactive migration name is needed. The persistent development database was not migrated or reset during implementation.

```bash
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

In a separate terminal or Railway worker service, use the existing durable worker command:

```bash
npm run render:worker
# One render/publication polling cycle:
npm run render:worker -- --once
```

The same database and private-storage configuration serve render and publication work. Etsy adapters are constructed lazily for actual publishing work, so deployments without Etsy credentials can continue rendering. Starting a real worker can execute already-confirmed publication jobs; use the following isolated fixture command for local verification instead of real shop credentials:

```bash
npm run demo:etsy-publishing -- --smoke
```

This command creates disposable PostgreSQL records, genuine local artwork/media/pricing approvals and encrypted fixture consent, with all live network access disabled. It demonstrates:

1. Approve Kingfisher, open its publication review and double-confirm. One queued job becomes fixture-confirmed live with ID, URL and sync time.
2. Fail media after the remote draft exists, construct a fresh worker and resume against the same ID with exactly one create for that job.
3. Accept creation but lose its response. Read-only reconciliation finds one exact candidate; explicit owner identity confirmation resumes that draft without another create.
4. Repeat with two candidate drafts. The job stays held, exposes the evidence and never creates a second listing. Another workspace is denied.

The script reports each step and removes its temporary data. It does not start a fixture web server or read the configured development database. In the seller UI, the corresponding path is **Your listings → approved listing → Publish to Etsy → confirm → publishing queue**. Return to sign-off after material changes. Use **Resume existing publishing job**, **Check remote outcome again** or explicit candidate confirmation as appropriate to the saved state.

Changed-file map:

| Area | Files |
| --- | --- |
| Durable records and migration | `prisma/schema.prisma`, `prisma/migrations/20261203000000_etsy_listing_publishing/migration.sql` |
| Publishing authority, translation and worker | `lib/etsy-publishing/{policy,service,worker,runtime,http}.ts`, `lib/listing-publication/service.ts` transactional exports |
| Etsy provider and actual scope grants | `lib/etsy/publish-provider.ts`, `lib/etsy/{config,provider,connections}.ts`, `.env.example` |
| Confirmation, queue and progress | `app/(seller)/workspaces/[workspaceId]/listings/[listingId]/publish/**`, `app/(seller)/workspaces/[workspaceId]/publishing/**`, `components/etsy-publishing/**` |
| Authenticated APIs | `app/api/workspaces/[workspaceId]/listing-library/[listingId]/publish/**`, `app/api/workspaces/[workspaceId]/publishing/**` |
| Existing navigation and worker | listing editor/sign-off pages, Jobs and alerts page, seller header/workspace picker, `scripts/render-worker.mjs`, `next.config.ts` |
| Disposable verification | `scripts/demo-etsy-publishing.mjs`, `package.json`, `tests/etsy-publishing*.test.ts`, `tests/etsy-publish-provider.test.ts`, `tests/helpers/etsy-publishing-*` |

Verification: final-source `npm run lint`, `npm run typecheck` and `npm run build` passed. The broader related regression run passed **137 tests**. Final PP-028 policy/integration verification passed **23/23** through the actual encrypted connection wrapper, with fixture HTTP operations; migration preservation/replay/schema comparison and private logging add **two passing focused checks**. Coverage includes concurrent confirmation, worker claims, hard restart with both leases abandoned, create-preflight failure before any POST, lost and malformed create responses, unique/ambiguous reconciliation, media/activation recovery, exact attributes, canonical PP-027 re-import, changed prices, lost authority and workspace isolation. The full repository suite was not rerun. `npm run demo:etsy-publishing -- --smoke` passed with the real connection wrapper and removed its disposable data.

Production Next/Chrome verification passed **23 browser checks**, with ten screenshots, no browser errors, keyboard confirmation and 360px/1280px layouts. A genuinely terminated separate `render:worker` process recovered its saved remote ID after only disposable leases were expired. Read-only reconciliation stayed held until explicit owner confirmation, and ambiguous candidates stayed held. Four fixture creates represented four distinct publication intents; restart and lost-response recovery added no create. The browser, worker, database, HTTPS keys and fixture bridges were cleaned up. Final attribute-set checks were added after that browser run and passed the final full publishing integration run and production build.

Live Etsy publishing was not exercised: it requires actual app approval, merchant write consent, current provider profile/taxonomy data and explicit acceptance of possible fees. Automated fixtures verify the sequence and recovery, not a live shop's listing eligibility or account charge. No live listing was published or fee incurred during verification.

## PP-029 — Reconcile changes and publishing conflicts

Open **Etsy publishing queue → Sync conflicts**, or follow the link from a published job or an imported listing's mapping page. Choose the linked shop/listing and **Check Etsy for changes**. The screen identifies the workspace, local shop, Etsy shop/listing ID, exact variant SKU and field, and shows **Last synced**, **DoodleFleet** and **Etsy** together. Opening saved comparisons makes no field changes. Checks read Etsy and retain immutable comparison evidence.

Supported fields are title, description, tags, and each mapped variation's effective selling price and stock. Money uses integer minor units in the existing supported currencies; known zero stock differs from unavailable data. Tags compare as an unordered semantic list. Copy and prices default to DoodleFleet ownership, stock to Etsy ownership. That ownership is retained with each field baseline and never causes an automatic overwrite.

### Three-way comparison and explicit decisions

The comparison distinguishes unchanged values, changes only in DoodleFleet, changes only on Etsy, identical changes on both sides, conflicting changes, missing baselines and unavailable variants. Identical edits are not conflicts. The last confirmed field value, version, source and actor/time remain recorded separately from a fresh observation.

For PP-028 publications, initial baselines come from immutable successful publication evidence: the exact approved write plan, final active observation's historical variation IDs and successful verification time. A matching current title or SKU is not proof of a common version. Imported legacy links and new/unproven variation IDs require explicit initial review before a baseline can advance. Checking Etsy does not approve supplier mappings or release orders.

Select individual fields, then **Preview selected decisions**. The server validates the selections and shows their exact result and whether it changes DoodleFleet, Etsy or both. Unselected fields stay untouched:

- **Keep DoodleFleet** sends the reviewed local field to Etsy, subject to current authority and any required material approval.
- **Accept Etsy** saves the reviewed remote value in the canonical local listing or its per-variant stock projection. It performs no Etsy write. Accepting a price preserves the product and approved pricing revisions; the listing-specific gross override accounts for its existing discount so the displayed net price matches Etsy.
- **Use an explicit merged value** can save a local proposal first. A new copy/price proposal needs PP-026 sign-off before it can be sent to Etsy. A local-only proposal retains the old sync baseline until both sides are confirmed equal. The job links back to sign-off and comparison for the second step.

Only the verified workspace owner may inspect, prepare or resolve sync changes. Operator, Reviewer, intake or platform Admin authority alone is insufficient. Remote copy and price changes require current exact PP-026 sign-off. A selected stock quantity is authorised only by the owner's explicit, recorded per-variant confirmation; it does not approve a complete listing or a supplier submission. A stale local value, remote value, baseline or variant identity requires a new comparison and decision. Repeated confirmation of the same reviewed choices recovers one durable job.

**Prepare local changes in the draft editor** keeps the canonical listing ID and Etsy link, and opens a local working revision through the existing editor. The remote listing remains live. Local proposals and accepting Etsy material values invalidate earlier material sign-off when appropriate. Their source product, approved prices and other listings retain their own values. A saved comparison is historical evidence; after local edits or confirmed decisions, check Etsy again for a current comparison or open the local listing to inspect its saved value.

### Safe existing-listing writes and partial recovery

The narrow adapter exposes reads and selected existing-listing copy/price/stock patches. It cannot create, activate or delete a listing, upload media or submit an order. It reuses PP-012/PP-028 encrypted credentials, current consent, shop identity and owned operation leases. Read-only listing consent can compare and accept remote data; remote mutations additionally require actual `listings_w` consent and the deployment's recorded app approval.

Etsy's official [inventory documentation](https://developers.etsy.com/documentation/tutorials/listings/) requires the complete inventory for an inventory update. The adapter reads it fresh, verifies the exact product/offering/SKU, changes only the selected value, removes documented response-only fields and preserves all other current writable values, properties and variation-axis arrays. It verifies the complete readback. Unsupported or ambiguous shapes, shared fields that would affect another variant, changed identities and unselected-value mismatches are held for review instead of silently dropped or rewritten. See also the [processing-profile migration](https://developers.etsy.com/documentation/tutorials/migration/) and [third-variation documentation](https://developers.etsy.com/documentation/tutorials/third-variation/).

Each durable job retains independent field decisions, actor/time, attempts, results and events. A baseline advances only after the exact local and remote field result is confirmed. A missing/disabled Etsy offering is **Unavailable**; a potentially accepted write whose result cannot be verified is **Remote outcome needs checking**. Retry reads uncertain results before considering another write, retains already-confirmed results and history, and does not resend those fields. Changed review evidence needs a new decision. The existing PostgreSQL worker claims jobs with leases and recovers abandoned work through the existing secure connection guard.

The checked Etsy API documents no conditional compare-and-swap for an entire inventory document. Fresh reads and complete readback protect the reviewed workflow and detect drift, but cannot make a simultaneous edit on Etsy's own website transactional with DoodleFleet. Detected preservation conflicts remain held; no blind compensating write is issued.

### Migration and the £24 / £25 / £26 local walkthrough

The additive migration is already named `20261203010000_etsy_listing_sync`. It adds field baselines, local stock values, immutable reviews, jobs, job items and append-only events. Existing listing, price, approval, import and publication records are preserved. The configured development database was not migrated or reset during implementation.

```bash
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

The existing separate worker handles renders, publication and sync decisions:

```bash
npm run render:worker
# One polling cycle for each work type:
npm run render:worker -- --once
```

For verification without real shop credentials, use only the isolated fixture command:

```bash
npm run demo:etsy-sync -- --smoke
```

It creates disposable PostgreSQL records and a genuine locally approved/published three-SKU fixture, while blocking live network requests. It demonstrates a £24 common price, a £25 local proposal and a £26 Etsy value; accepting Etsy updates the real listing preview to £26 without an Etsy write, including a nonzero existing source discount. It then applies an approved description while preserving Etsy stock, verifies identical edits and stale-review rejection, and runs three stock decisions with one confirmed update, one accepted-but-timed-out update and one unavailable variation. Retrying confirms the uncertain result by reading it, preserves the first result and retains the third hold and decision history. Temporary data is removed. The command is a service-level walkthrough, not a fixture web server.

In the UI, the equivalent path is **Sync conflicts → Check Etsy for changes → choose fields → Preview selected decisions → confirm → sync job**. Use **Edit the DoodleFleet value** or the existing editor to prepare proposals. Obtain sign-off before sending changed copy or prices. After a decision, open the local record or check Etsy again; use **Retry unresolved records** for recoverable outcomes, and make a new decision when review evidence changed.

Changed-file map:

| Area | Files |
| --- | --- |
| Durable data and migration | `prisma/schema.prisma`, `prisma/migrations/20261203010000_etsy_listing_sync/migration.sql` |
| Baselines, comparisons, approvals and recovery | `lib/etsy-sync/{policy,data,service,worker,runtime,http}.ts` |
| Existing-listing provider and connection reuse | `lib/etsy/sync-provider.ts`, `lib/etsy/publish-provider.ts`, `lib/etsy/connections.ts` |
| Seller comparison and result pages | `app/(seller)/workspaces/[workspaceId]/sync-conflicts/**`, `app/(seller)/workspaces/[workspaceId]/sync-jobs/**`, `components/etsy-sync/**` |
| Authenticated APIs | `app/api/workspaces/[workspaceId]/sync-conflicts/**`, `app/api/workspaces/[workspaceId]/sync-jobs/**` |
| Navigation and worker integration | publishing queue, mapping page, publishing summary, seller header/workspace picker, `scripts/render-worker.mjs`, `next.config.ts` |
| Fixture and regressions | `scripts/demo-etsy-sync.mjs`, `package.json`, `tests/etsy-sync*.test.ts`, `tests/helpers/etsy-sync-*` |

Verification: final-source `npm run lint`, `npm run typecheck` and `npm run build` passed. The build fetched the repository's existing Google fonts with network access; the first restricted-network attempt failed only at that download and no font or layout replacement was made. The broader related Node run passed **151 tests**. Final PP-029 policy/integration passed **13/13**, and unchanged private logging plus genuine PP-028 migration preservation/replay/schema comparison add two passing checks. Eight provider checks passed, including exact full-inventory preservation, three-axis metadata, narrow copy patches, read-only consent, changed identity holds and lost-response readback. The full repository suite was not rerun.

The focused journeys prove the £24/£25/£26 conflict, real canonical £26 net-price adoption despite an existing discount, untouched approved pricing history, required material approval and merged-value gating, legacy copy review without inventing approved prices, stale decisions, concurrent opposite decisions, unavailable/unknown partial outcomes, retained receipts and workspace isolation. `npm run demo:etsy-sync -- --smoke` passed all five walkthrough stages and removed its disposable data.

Production Next/Chrome verification passed **21 checks**, with nine screenshots, keyboard operation, 360px/1280px layouts and no browser errors. The verified menu path is **Jobs and alerts → Etsy publishing queue → Sync conflicts**. Actual encrypted sessions, the real HTTP adapter and a separate production `render:worker` process performed 85 fixture GETs, one selected description PATCH and two selected stock PUTs; no POST or DELETE was sent to the provider. Accepting Etsy made no remote write; retry made no additional PUT and retained the first field's original confirmation time. Operator, Reviewer, unrelated seller and ungranted Admin direct access were denied. Disposable database, web/worker processes, Chrome profile, HTTPS keys and provider/storage bridges were cleaned up.

Live Etsy updates were not exercised. Actual merchant credentials, app approval and account-specific provider behaviour remain a separate live check; the fixture workflow cannot change a real shop or incur a fee.

## PP-030: Launch sign-off and recovery record

Open **Work > Jobs and alerts > Etsy publishing queue > Launch checklist** in the merchant workspace. Only its verified owner can inspect this shop/order evidence or authorise spend and launch sign-off; Operator, Reviewer and platform Admin alone do not gain those permissions. All new pages and API operations recheck the current account and workspace grant. The workflow records externally performed actions and makes no Etsy, order, carrier, payment or supplier call.

A pilot pins one shop and an immutable selection of PP-028 Etsy-confirmed live publication jobs, including their exact local revisions and external identities. Selecting a different set creates a new numbered pilot. Earlier evidence and decisions remain readable. Each listing links to the confirmed publication record and its live Etsy URL. Desktop and mobile inspections record hero, price, variants, result, inspected details, evidence reference, authenticated actor and server time. A wrong field creates a critical defect against the affected listing. Known confirmed copy/price or identity changes invalidate inspections of an older basis.

The owner's test-spend authorisation records its permitted external route, permission reference, amount, currency, reason and a separate PP-005 consent record. Explicit zero is different from missing spend. The actual order reference must identify one of the selected listings and its authorised route/spend; tracking evidence separately records the issued reference, carrier, issue date and evidence for that actual order. Placeholder references, publication success and spend consent cannot substitute for order-to-tracking evidence. Use non-sensitive references; do not record buyer addresses, payment details or credentials.

Defects retain severity, responsible person, next action and append-only status history. Recovery records what needed pausing, what was corrected/restored on Etsy and who rechecked the live result and when. A critical defect requires new, matching recovery evidence in its current cycle before resolution. Reopening starts another cycle: an old recheck cannot clear it. Removing or replacing the pilot selection cannot bypass an unresolved critical defect elsewhere in the same shop. Earlier recovery and sign-off decisions remain retained.

Readiness lists actionable blockers. Owner sign-off rechecks the current evidence and fingerprint under the workspace lock and records one exact immutable snapshot through PP-005, with linked PP-004 work records. Concurrent retries create one decision. Ordinary task completion or generic approval decisions cannot authorise spending, resolve a launch defect or approve expansion. The separate server gate is `createLaunchChecklistService(...).eligibility(actor, workspaceId, pilotId)` (also `GET /api/workspaces/[workspaceId]/launch-checklists/[pilotId]/eligibility`); future batch release must call it afresh rather than trusting a historical sign-off flag. It returns `eligible`, current fingerprint, matching sign-off ID and linked blockers. Missing required evidence or a reopened critical defect immediately blocks expansion again. Batch publishing is not implemented here.

Changed-file map:

- `lib/launch-checklists/`: canonical evidence/readiness service, policy, private HTTP/runtime wiring and PP-004/005 adapter.
- `app/(seller)/workspaces/[workspaceId]/launch-checklists/`, `app/api/workspaces/[workspaceId]/launch-checklists/` and `components/launch-checklists/`: shop/pilot selection, inspection, test-order/tracking, defect recovery, retained decisions and expansion gate.
- Existing publishing queue/navigation/picker, task/approval routes and workspace task/Home/approval services: working entry points and protection from delegated evidence leaks or generic-decision bypasses. `next.config.ts` excludes private launch routes from development request logging.
- `prisma/schema.prisma` and `prisma/migrations/20261203020000_shop_launch_checklist/migration.sql`: five additive launch tables and scoped relationships, plus dedicated task/approval subjects; no rewrite of existing shop, catalogue, publication or sync data.
- `tests/launch-checklist*`, `tests/helpers/launch-checklist*`, `scripts/demo-launch-checklist.mjs`, `package.json`: focused fixtures, regression/migration coverage and the reproducible no-network demonstration.

Apply the supplied, named migration; no interactive migration name or reset is needed:

```powershell
npm run db:generate
npm run db:migrate:deploy
```

The migration is additive and transactional. Run deployment migration against the intended backed-up deployment database as usual. Verification uses a fresh disposable PostgreSQL cluster, including replay from genuine PP-029 data and schema-drift checking; it never uses the configured Railway/local working database.

The shortest fixture walkthrough is:

```powershell
npm run demo:launch-checklist -- --smoke
```

It creates a genuine approved catalogue and fixture-confirmed PP-028 Kingfisher publication, records passing desktop/mobile inspections and GBP 15.00 authorised spend, and proves actual order/tracking is still missing. It adds non-sensitive fixture order/tracking references, proves a critical wrong-price defect rejects direct sign-off, records the external correction/live recheck/resolution and signs off once under concurrent confirmation. Finally it reopens the defect, proves expansion is blocked while the old decision remains readable, checks isolation and deletes its disposable data. Live network calls are disabled; no purchase, fee or live Etsy modification can occur.

To follow the screens with prepared disposable fixture data: open the publishing queue, select **Launch checklist**, choose the shop and Kingfisher's confirmed publication, then create the pilot. Record each device inspection and authorise the permitted route/spend. Follow **Actual order evidence** then **Order-to-tracking evidence**. Use **Flag an issue with this listing**, record a critical wrong-price issue and observe the readiness blocker. Record **Recovery and recheck**, then resolve it with evidence and sign off the current pilot. Refresh, open retained sign-off evidence, then reopen the defect and verify expansion is blocked again. Do not make a real test purchase or change a live shop while following the fixture walkthrough.

Verification completed for PP-030: repository lint, typecheck and production build passed. The focused policy/API/migration/logging coverage passed **13 checks**, the existing workspace access/tasks/approvals/Home and task-policy coverage passed **51 checks**, and the native production-build browser run passed **19 checks** with six screenshots, keyboard use and 360px/1280px layouts. The four-stage disposable CLI walkthrough passed and removed its data. The migration test replayed genuine PP-029 records, preserved earlier publication/media bytes, redeployed without data changes and found no Prisma schema drift. No browser errors or external provider requests occurred in the launch journey. The complete repository-wide test suite was not run; the relevant regression suites were run. Live orders, charges and Etsy edits were deliberately excluded.

Reproduce the focused regression run after `npm run db:generate`:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/launch-checklist-policy.test.ts tests/launch-checklist-logging.test.ts tests/launch-checklist-migration.test.ts tests/launch-checklist.integration.test.ts
```

## PP-031: Ingest paid orders and reconcile receipts

Open **All orders** from the seller navigation in the active workspace. Owners can filter by shop, open a receipt and its distinct transaction lines, start or resume reconciliation and see the last successful reconciliation alongside any current failure. Operators, Reviewers, unrelated sellers and platform Admin without workspace-owner authority cannot read order evidence or queue shop reconciliation. The personal `/orders` entry opens the owner's workspace; shared routes remain explicit under `/workspaces/[workspaceId]/orders`.

Order reads require additional, explicit merchant consent. On the selected shop's **Connections** page choose **Authorise order reads**, complete Etsy consent and confirm the verified shop. This requests `transactions_r` together with shop identification and that connection's existing approved scopes, preserving listing access. A deployment must already have actual app approval for the scope and record it in `ETSY_APP_APPROVED_SCOPES`; changing that setting alone does not grant merchant consent. Existing listing/import/publishing connections remain usable without order permission. Credentials remain encrypted and server-side.

The read adapter follows the current official [receipt list operation](https://developers.etsy.com/documentation/reference/#operation/getShopReceipts), [single-receipt operation](https://developers.etsy.com/documentation/reference/#operation/getShopReceipt), [receipt transaction operation](https://developers.etsy.com/documentation/reference/#operation/getShopReceiptTransactionsByReceipt), [authentication scopes](https://developers.etsy.com/documentation/essentials/oauth2/) and [rate limits](https://developers.etsy.com/documentation/essentials/rate-limits/), checked against Etsy's [published OpenAPI schema](https://www.etsy.com/openapi/generated/oas/3.0.0.json). It uses GET, bounded receipt pagination and a fixed last-modified window sorted ascending. The transaction-by-receipt endpoint has no documented limit/offset, so the adapter requires its complete declared result count. Integer identifiers retain their source lexemes, and money retains its exact amount, divisor and currency. Documented nullable fields, fully/partially refunded states and zero-quantity evidence are handled explicitly. A zero-quantity or changed-identity line needs review.

Scanning is intentionally unfiltered by paid status: a later cancellation/refund must still update a previously imported paid order. New unpaid receipts are skipped, while previously imported receipts remain reviewable. Each complete receipt and all of its transaction lines are saved atomically to the existing canonical Order and new receipt sidecars. Database uniqueness uses workspace, external shop and external receipt/transaction IDs. Different transactions sharing a SKU remain separate. A second local shop cannot duplicate or take over an existing external shop's receipt identity.

Matching uses reviewed PP-027 shop/listing/variation links and exact, unambiguous catalogue evidence. It preserves missing identifiers and unmatched lines rather than guessing from a title. Matched artwork references identify their actual source; an unknown purchase-time master version stays unknown. Original purchase mappings and source snapshots remain retained. A changed source identity cannot automatically clear its review hold on a later retry. Existing PP-022 bundle OrderLine snapshots and legacy local orders remain intact; receipt-owned orders reject ordinary CRUD edits and deletion. Importing a receipt does not approve supplier mappings or submit fulfilment.

The durable worker claims one safe page at a time, saves receipts before committing its page checkpoint and verifies the window's stable identifiers before advancing the shop cursor and last-success timestamp. An interrupted page is replayed idempotently; a changed page set restarts within bounded limits. Initial reconciliation covers available history from Etsy's supported lower timestamp. Later checks use a seven-day overlap, and **Check the complete receipt history** supports older missed receipts. Authorised connected shops are checked periodically, approximately every 15 minutes while a worker is running. Bounded retries honour Etsy retry delays. Failure evidence remains visible until a successful complete reconciliation. Unknown/removed receipts remain a check-needed outcome, with saved local lines preserved.

This checkout has no existing verified Etsy order-event receiver. It uses the permitted pull plus the same current-receipt refresh operation for notification hints: event status is never accepted as order truth. The worker fetches the current receipt under the authorised connection before applying it. A cancellation is terminal for the canonical order, so an older paid snapshot cannot reopen it. Cancellation does not delete the historical lines, even when Etsy returns an empty current transaction list. Refund evidence remains separate. Buyer names, email, street addresses and messages are excluded from this slice's persisted receipt DTOs and logs.

Changed-file map:

- `lib/etsy-receipts/`: owner-scoped order reads, canonical ingestion/matching, durable reconciliation jobs, persisted cursors, checkpoint recovery, worker/runtime and HTTP errors.
- `lib/etsy/receipt-provider.ts`, existing Etsy configuration/connection/command code, shop connection page/actions: documented GET operations, encrypted receipt sessions and explicit additional consent.
- `app/(seller)/orders`, `app/(seller)/workspaces/[workspaceId]/orders`, `app/api/workspaces/[workspaceId]/orders` and `components/orders`: All orders, exact receipt/line review, job progress, retry and refresh.
- Seller navigation/header/picker, Jobs and alerts entry, `next.config.ts`, `lib/data/resources.ts`: working routes, private request logging and receipt-owned order protections.
- `prisma/schema.prisma` and `prisma/migrations/20261203030000_etsy_receipts/migration.sql`: six additive receipt/cursor/job/checkpoint/history tables, relations and scoped constraints; no replacement of legacy Order or bundle OrderLine records.
- `scripts/orders-worker.mjs`, `scripts/render-worker.mjs`, `scripts/demo-etsy-receipts.mjs`, `package.json`, `tests/etsy-receipt*`, `tests/etsy-order-provider.test.ts` and fixture helpers: worker integration, the standalone order worker and disposable regression/recovery proof.

Apply the supplied named migration; no migration-name prompt or database reset is required:

```powershell
npm run db:generate
npm run db:migrate:deploy
```

For normal local operation, run the web app with `npm run dev`, then start the worker in another terminal:

```powershell
npm run orders:worker
```

`npm run orders:worker -- --once` executes one worker cycle. The existing `npm run render:worker` also processes these same receipt jobs; the standalone orders command does not require R2/image configuration. Workers share the PostgreSQL claim/checkpoint records and can safely run independently. A separate Railway worker service can use `npm run orders:worker` with the same database URL and existing server-side Etsy app/access/encryption settings as the web deployment. Retain the stable token encryption key, apply migrations before starting the new worker and keep app approval distinct from merchant consent. No new production secret names were added.

The shortest fixture-only missed-receipt walkthrough is:

```powershell
npm run db:generate
npm run demo:etsy-receipts -- --smoke
```

It creates its own disposable PostgreSQL cluster and real approved catalogue/import/connection fixtures. Concurrent requests and two workers converge on one receipt with Kingfisher quantity two and Botanical quantity one. A fixture429 interrupts the final page; earlier rows and the checkpoint survive without advancing last-success. Resuming the same job recovers the missing receipt exactly once and exposes its unmatched identifiers. Cancellation followed by an old paid-notification hint remains cancelled after a current-receipt fetch, with the original lines intact. All provider responses are local fixtures, live network calls are disabled, and the database is removed at the end. This walkthrough cannot place a supplier order or change a live Etsy shop.

On the prepared disposable UI, choose **All orders**, filter CosyHousePrints, select **Reconcile**, and open the saved job. Leave and reopen it to see persisted progress. After the fixture worker runs, open the receipt and verify the two separate quantities and original identifiers. Simulate the page failure in the fixture, observe the unchanged last-success and current failure, then select **Resume saved reconciliation**. The missed receipt should appear once; its unmatched line links to the existing listing/variation review journey.

Verification for PP-031: **21** focused ingestion/policy/migration/recovery checks, **17** receipt-provider/consent checks and **101** existing regression checks passed. The production-build native browser run passed **17** checks with seven screenshots, keyboard/360px/desktop use, no browser errors and 55 fixture GETs with no provider writes. The four-stage disposable CLI walkthrough passed and removed its database. Coverage includes crash recovery across both leases, stable timestamp verification, fair scheduling after ten ungranted shops, whole-receipt rollback, legacy history preservation, safe configuration/credential failures and retry delays longer than a day. Repository lint, typecheck and build passed. The full repository-wide test suite was not run; the relevant suites above were run. Live merchant credentials, purchases, supplier submissions and live Etsy changes were deliberately excluded.

Reproduce the focused checks after `npm run db:generate`:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/etsy-order-provider.test.ts tests/etsy-receipt-policy.test.ts tests/etsy-receipt-logging.test.ts tests/etsy-receipt-migration.test.ts tests/etsy-receipt.integration.test.ts tests/etsy-receipt-recovery.test.ts
```

## PP-032: Order detail and readiness checks

All orders keeps its existing receipt links at `/workspaces/[workspaceId]/orders/[orderId]`. The detail page now separates **buyer payment**, **readiness for release**, **supplier progress** and **Etsy status**. A paid or Ready receipt is never described as dispatched. Existing local bundle orders and original PP-031 receipt observations remain readable.

Each transaction shows the purchased SKU, exact variant, quantity, destination, purchase-time price/personalisation policy, buyer wording, gift instructions, proof evidence and current assigned holds. Only the verified workspace owner can read buyer details or change readiness evidence; an Operator assignment grants responsibility, not buyer-data access. Platform Admin and workspace membership alone grant no order access.

The shared server operation is `createOrderReadinessService(...).releaseEligibility(actor, workspaceId, orderId)`, also exposed as authenticated `GET /api/workspaces/[workspaceId]/orders/[orderId]/readiness/eligibility`. It rechecks current authority and source records, returns a per-line decision with blocker links, and makes **no supplier submission**. A later fulfilment implementation must call it again at release time rather than trust a previous page result.

- Physical lines use current PP-021 variant/market compatibility, approved sample and print checks, and PP-064 connection/routing/funding/fallback checks. Digital lines skip postal, printer-mapping and supplier funding/submission checks.
- PP-019 wording and buyer-proof requirements resolve at the original purchase time, including later imports. Wording uses the same length, accent, multiline and rendered-fit checks as the template. Explicit buyer instructions without an approved policy effective at purchase create a hold, including when no template exists. Buyer approval evidence identifies the exact line, purchase policy and input fingerprint. This records the buyer's externally observed decision; it does not send a proof or approve on their behalf.
- PP-023 price checks resolve approved revisions effective at purchase; receipt amounts remain separate from the catalogue price assessment. Missing inputs are holds, not zeroes.
- Address validation is explicitly **completeness only**. It does not claim postal verification, deliverability or supplier acceptance. A changed provider address replaces the whole group rather than combining a new street with an old postcode. An explicitly merchant-confirmed address retained when Etsy withholds postal data is labelled as merchant evidence.
- One persistent hold exists per transaction and blocker code. Evaluations close only resolved source conditions and retain assignment/events when a condition returns. New holds default to the workspace owner; an owner may assign an active Operator or responsible team. Revoked assignees remain visible for reassignment. Readiness work items reuse PP-004 records, but generic task completion cannot clear a hold or release an order; non-owners cannot see these private order tasks through task lists, Home counts or deep links.
- Cancelling a receipt creates a release blocker for **every** retained transaction. PP-031's sticky cancellation and current-receipt reads prevent an older paid notification from reopening it. Supplier progress stays **Not submitted** throughout this ticket.

Private buyer intake is opt-in through **Refresh buyer details from Etsy** or the owner's confirmed manual form. It uses the existing encrypted, shop-bound `transactions_r` grant and GET-only receipt/transaction requests. A restricted postal response remains unknown. Explicit personalisation answers (property ID 54 or a positive question ID) are isolated from ordinary inventory variations; general receipt snapshots, task messages and development request logs exclude these private answers. See the official [receipt endpoint](https://developers.etsy.com/documentation/reference/#operation/getShopReceipt) and [personalisation migration guide](https://developers.etsy.com/documentation/tutorials/personalization-migration/). The previous merchant correction survives an unchanged provider refresh; stale forms reject overwriting newer evidence. No buyer email, credentials, general conversation or arbitrary media URL is requested or fetched.

### Migration and local verification

The named additive migration is `20261203040000_order_readiness`. It adds private buyer evidence, unique line holds, append-only hold events and buyer-proof evidence; it extends the existing task source constraint without changing previous receipt, bundle, draft or listing data. Apply committed migrations without a name prompt:

```powershell
npm run db:migrate:deploy
npm run db:generate
```

The smallest reproducible walkthrough creates and removes its own PostgreSQL database. All external transport is fixture-only; it does not read the configured merchant database or require Etsy, supplier or R2 credentials:

```powershell
npm run demo:order-readiness -- --smoke
```

It imports a real fixture receipt through the existing receipt worker, shows a Ready Kingfisher line and exactly two nursery holds, fixes the nursery mapping, refreshes twice, supplies accented wording, records exact buyer-proof evidence once, then cancels the receipt and verifies every line stays blocked and another seller is denied. It also proves no supplier submission occurs. For focused repeatable regression checks:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/order-readiness-policy.test.ts tests/order-details-provider.test.ts tests/order-readiness-logging.test.ts tests/order-readiness-migration.test.ts tests/order-readiness.integration.test.ts
```

In the web app: sign in as the workspace owner, open **All orders**, choose the receipt and inspect **Readiness for release**. Open a line's exact mapping link, correct the mapping, return to the same workspace/order and select **Recheck readiness**. Open **Record or correct buyer details**, enter the buyer-confirmed wording and a short evidence reference, then save. Any purchase-time proof hold remains until the owner records the buyer's explicit approval evidence for that wording. Use a second seller profile to verify the private receipt URL is denied. The page is deliberately a preparation/review screen; there is no supplier release button.

Verification for PP-032: **20** new core checks, **7** private-provider checks, **8** existing renderer checks and **95** related predecessor checks passed (**130** automated checks total). The production-build browser run passed **19** journey/security checks plus **8** viewport checks at 360px/1280px, with eight screenshots and no browser errors. It used 12 fixture GETs and made no provider write or supplier submission; its Chrome, Next server, bridge and private test database were removed. Repository lint, typecheck and production build passed. The four-stage disposable CLI walkthrough passed. The repository-wide test suite and live provider verification were not run; all receipt, buyer, funding and supplier outcomes used local fixtures. Your working database was not migrated as part of this verification.

Changed-file map: the existing order page plus `components/orders/readiness*.tsx`; scoped readiness/buyer/assignment/proof API routes under the existing order URL; `lib/order-readiness/`; opt-in Etsy private details provider/session and sanitisation; transaction-safe PP-019/023/064 checks; private order-task guards in the task/Home paths; Prisma schema/migration; focused fixture, integration, policy, provider, logging and migration tests; and `scripts/demo-order-readiness.mjs`/its npm command.

## PP-033: Buyer proof and immutable production file

Open **Proof queue** in the signed-in seller menu, or follow **Open this line in Proof queue** from an imported receipt. The queue stays in `/workspaces/[workspaceId]/proofs`; each entry opens its exact transaction line. Only the verified workspace owner can prepare proofs, read private order evidence, share links, reopen a correction or retrieve production files. Operator, Reviewer and platform Admin grants alone do not expose buyer wording or files.

The existing `npm run render:worker` processes two durable jobs per proof version. First it composites the exact purchase-time PP-019 approved print and confirmed buyer text using the retained font, placement, crop and border. For physical purchases it also compares the retained purchased variant size with the approved print settings; an A4 template cannot produce an A3 SKU file, and missing physical specifications remain held. It then reads that stored full-resolution PNG and derives the buyer preview from those exact bytes. Both jobs retain their immutable source and version references, bounded retries and lease recovery. Generic artwork jobs cannot expose these private renders through lists, counts, retries or file URLs, including to otherwise-authorised artwork Operators. Use the private Proof queue for progress and retry. Superseded or cancelled work cannot replace the current version.

Sharing is deliberately explicit and works without marketplace messaging credentials:

1. Inspect the completed proof. Choose **Prepare private buyer link**, a 1-168 hour expiry and a reference identifying the permitted channel/order conversation.
2. Copy the returned link and send it to this buyer through that permitted channel. DoodleFleet makes no marketplace-message or email call. The raw token exists only in this response/browser memory and in the link fragment; PostgreSQL stores its hash. A replacement link revokes the previous link.
3. Choose **Confirm I sent this link now** and record the sent-message reference. This confirmation activates the buyer link and starts the agreed reminder timing. Preparing, opening or refreshing a proof does not count as sending it.
4. The buyer opens the link, inspects the preview and explicitly confirms **Approve this exact version** or **Request changes** with a comment. Merely opening the page records no decision.

The capability is in `#token=...`, never the request path or query. The public page sends it only in bounded JSON POST bodies to the scoped view/preview/decision endpoints. These routes use private/no-store responses, no-referrer and development-log exclusions. The buyer gets only this version's preview and wording, not addresses, sibling lines, workspace records or the production download. Consent is identified as a buyer decision via the exact scoped private link; this is not an authenticated buyer account or a decision made by an ordinary workspace task.

A decision is unique per proof version and atomically records the server timestamp, exact private production reference and SHA-256. Submission rechecks link expiry, intended line/version, current owner authority, cancellation, current inputs and render identity. Conflicting decisions and stale/superseded links cannot approve a correction. Approving twice returns the original outcome. Private file reads verify the bytes against the stored hash.

When a buyer requests changes, correct the wording on the linked order and generate the next version. A seller can also **Reopen correction and hold this line** after approval. Earlier files and decisions remain retrievable as history. This creates a current proof hold immediately and invalidates the old link; a new render needs a new buyer decision. The PP-019 revision allowance and reminder hours come from the version effective at purchase. Exhausted revisions block another render and explain that extra work needs agreement; editing today's policy cannot rewrite the purchased allowance. Starting this explicit proof workflow requires a buyer decision even if the original policy made proofs optional; ordinary lines outside this workflow retain their existing policy behaviour.

PP-032 re-evaluates every other readiness condition independently. An approved proof cannot clear funding, mapping, address, payment or cancellation holds, and the former manual proof-evidence action cannot approve a managed production proof. The future fulfilment integration can call `fulfilmentReference(actor, workspaceId, lineId)` to obtain the exact current approved version, render reference and hash, then `productionFile(...)` to retrieve verified bytes. It must separately call the fresh PP-032 release-eligibility check before submitting anything. Retrieving the file never submits an order.

Reminders are owner follow-up notifications, not unpermitted automatic buyer messages. The first confirmed send fixes one due time per proof version using the purchase policy (for example, 48 hours after proof sent); replacement links do not restart it. The existing render worker processes the durable reminder record. The default adapter records an in-app **reminder due** event visible on the private proof history. An injected notification adapter must honour its stable idempotency key; local fixtures simulate a lost delivery response and prove retries do not deliver twice. Decisions, corrections, supersession, expired links and cancellation suppress pending reminders. Failed delivery retains a safe error and has bounded automatic retries.

### Migration and shortest fixture walkthrough

The named additive migration is `20261203050000_buyer_proofs`. It adds line state, immutable proof versions/decisions/events, hashed links and one durable reminder per version. It extends render-kind constraints for production files and their previews. Existing PP-032 receipt, buyer evidence, hold/task history and manual proof records are preserved. For your local app database:

```powershell
npm run db:migrate:deploy
npm run db:generate
npm run dev
# Separate terminal, using the same database/private storage configuration:
npm run render:worker
```

No new provider credential is needed. Production uses the existing private R2 environment and stable `BETTER_AUTH_URL` (HTTPS for a deployed buyer link). The private storage adapter accepts `buyer-proof-files/` and `buyer-proof-previews/` prefixes in the same private bucket; browser upload URLs cannot write those immutable keys. Use the existing Railway render-worker service and command. The worker also services its existing persisted jobs, so use the disposable command below for verification without any live provider operations.

```powershell
npm run demo:buyer-proofs -- --smoke
```

This creates and deletes its own PostgreSQL database, keeps genuine print bytes in local test storage and captures notifications in memory. It walks through **Elodie version 1 -> requested accent correction -> version 2 with Élodie -> stale version 1 rejected -> duplicate version 2 approval -> retrieved production checksum verified -> reopened line held while its sibling remains ready**. It exercises the purchased revision limit and reminder suppression. No Etsy, buyer-email, supplier, payment or live R2 credentials are used.

Focused tests:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/buyer-proof-renderer.test.ts tests/buyer-proofs-logging.test.ts tests/buyer-proofs-migration.test.ts tests/buyer-proofs.integration.test.ts
```

Verification for PP-033: **21** final feature checks passed (including the actual R2 adapter, genuine PP-032 migration/preservation/replay/schema comparison and 13 order-line journeys plus their parent test). **63** predecessor checks, **8** existing personalisation renderer checks and **5** existing R2 storage checks also passed: **97 automated checks total**. Coverage includes independent funding holds after buyer approval, reopening during a blocked file read, A3/A4 mismatch rejection before queue creation, and conditional immutable writes for both proof prefixes. Lint, typecheck and production build passed. The disposable four-stage CLI walkthrough passed.

The production-build native browser run passed **18 journey/security checks plus 8 viewport checks** at 360px/1280px, with eight screenshots and no browser errors. It used the real separate render-worker command and real storage adapter against local HTTP storage, recorded one reminder for one due time, verified one version-2 approval after duplicate clicks and compared the downloaded production bytes with the fulfilment hash. Its eight fixture Etsy GETs made no provider writes; supplier call counts stayed unchanged. Chrome, Next, worker, bridge and private database were removed. The first browser attempts exposed and then verified the fix for an additional final-key allowlist in the production storage adapter; the new fake-SDK regression prevents recurrence. The full repository-wide suite and live R2/provider/buyer-message verification were not run. Your working database was not migrated during these fixture checks.

Changed-file map: `lib/buyer-proofs/` holds the domain, private file lookups and render source/settings; `lib/personalisation/renderer.ts` reuses the exact glyph layout for full-resolution files; `lib/render-jobs/{worker,service}.ts`, private storage and `scripts/render-worker.mjs` extend the existing worker; `lib/order-readiness/` integrates current proof holds; `components/buyer-proofs/`, the scoped queue/detail/public pages and their APIs provide the seller/buyer journey; the seller header/navigation/workspace picker and order detail link expose it; `next.config.ts` protects private requests; Prisma schema/migration, fixture/regression tests, the disposable demo, npm command and this documentation complete verification.

## PP-034: Submit an order to PrintShrimp once

Open an imported receipt in **All orders**, then **Submit to PrintShrimp**, or use **Supplier submissions** in the seller menu. The workspace, shop, receipt, physical quantities, destination, mapped options, approved artwork sources and SHA-256 hashes appear before confirmation. Digital downloads are excluded. Blockers link to the affected line or source record. Buyer payment, supplier submission, supplier payment and Etsy status have separate labels; creating or paying a supplier order never records Etsy dispatch.

The verified workspace owner can submit. To authorise an active Operator, open the shop's **Connections → PrintShrimp → Manage authorised submitters**, select the named person, expiry and reason, then explicitly grant this shop's order-release permission. It includes the necessary buyer delivery details and potential release through the configured wallet automation. Ordinary Operator, Reviewer, platform Admin and intake permissions alone grant no release access. Revocation, membership and expiry are rechecked on every protected request and immediately before sending. Operators use the scoped release view; this grant does not expose the owner's general buyer-evidence, proof-management or supplier-credential APIs.

### Readiness, recovery and payment

Confirmation persists one intent and stable `PP-...` external reference for the order before a supplier write. It pins the authorised account generation, shop routing, funding decision, destination, mapping, quantity and exact approved production file. The worker repeats PP-032 readiness and PP-064 fulfilment checks immediately before the request. An Etsy-forwarded order, cancellation, reopened proof, lost grant or changed review blocks the send. Personalised lines use the current approved PP-033 production version; both stored metadata and retrieved file bytes must match its SHA-256. Each supplier option's file requirements and the provider's 50 MB limit apply to the final file, not just its source print.

Workers claim persisted leases and record an irreversible send-start fence before the network call. Concurrent confirmations, workers and restarts reuse the same intent. Before a send has started, the owner can correct a blocker and explicitly review the changed contents using that same intent/reference. After a send has started, only reconciliation is available. A timeout, lost response, malformed reply or restart leads to exact-reference lookup. A confirmed matching order records its supplier ID; an inconclusive lookup leaves **Needs reconciliation**, the reference and a manual next action. A missing lookup or the paid-only order list never justifies another create request. The UI retains the recorded submission contents separately from today's order data.

Choose **Check this supplier order and payment** to queue a read-only check against that same reference/ID. An unpaid order names the recorded payment owner and fallback. Payment takes place through PrintShrimp's configured wallet automation or the merchant's manual process. DoodleFleet has no pay/top-up operation. A subsequent check can record payment without replacing the supplier ID or changing Etsy's dispatch state. If inputs or holds changed after sending, reconcile with the recorded fallback before paying or proceeding.

Artwork remains in private storage. Only the supplier receives the short-lived HTTPS file capability, valid for at most 24 hours; PostgreSQL stores its token hash. GET and HEAD recheck the pinned file, current approval, receipt and authority, and verify the returned bytes. Cancellation, proof reopening or revoked authority prevents fresh retrieval. Credentials, capability URLs and buyer addresses are excluded from audit events, client status messages and application request logging. Configure any deployment proxy/access logs to redact the capability query string as well.

### Verified supplier capabilities and deployment

Checked against PrintShrimp's official [API Reference](https://printshrimp.com/blogs/ai-agents/api-reference), [Get Access](https://printshrimp.com/blogs/ai-agents/get-access), [Limits and Errors](https://printshrimp.com/blogs/ai-agents/limits-and-errors) and [Sell Prints Anywhere](https://printshrimp.com/blogs/ai-agents/sell-prints-anywhere) on 3 December 2026:

- `POST /api-create-order` accepts `external_order_number`; a duplicate reference is rejected. Each `products` entry is one print, so two copies become two entries. There is a 50-print limit; this slice holds larger orders instead of silently splitting them.
- `GET /api-get-order` with `external_order_number` or `order_id` retrieves one order, including unpaid Pending orders. Its unfiltered list contains paid orders only. The response supplies the supplier ID, status and payment state.
- Direct artwork URLs must be public HTTPS capabilities to the exact file. This implementation sends PNG/JPEG approved files and documented size/frame/paper specifications. A saved supplier SKU is not assumed to identify the approved artwork.
- Creation is not payment. Payment, wallet top-up, changing auto-pay settings, order editing and cancellation have no documented API in this slice. There is no supplier sandbox; all implementation verification used local fixtures, with no live order or charge.

The named additive migration is **`20261203060000_supplier_order_submission`**. It adds scoped grants, one durable intent per order, private file capabilities and append-only submission events, with composite workspace references and database immutability guards. Existing orders, proofs, mappings and shop settings are retained. Apply the checked-in migration without an interactive migration-name prompt:

```powershell
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

In a separate terminal, using the same database and server configuration:

```powershell
npm run orders:worker
# One bounded worker cycle:
npm run orders:worker -- --once
```

The existing orders worker now processes both receipt reconciliation and confirmed supplier intents. Run it as a separate Railway service with this same command. Use the existing `DATABASE_URL`, `PRINTSHRIMP_CREDENTIAL_ENCRYPTION_KEY` and encrypted PP-064 supplier account, plus private `R2_ACCOUNT_ID`, `R2_BUCKET_NAME`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and optional `R2_JURISDICTION`. `BETTER_AUTH_URL` must be the stable externally reachable HTTPS origin so PrintShrimp can retrieve its capability. Keep the bucket private. Viewing navigation or an unqueued release page does not require live R2/provider credentials. A worker processing a confirmed intent with real credentials can create a real order; use the disposable fixture below for local verification.

### Shortest local walkthrough and timeout recovery

```powershell
npm run demo:supplier-orders -- --smoke
```

This creates and removes its own local PostgreSQL database, uses genuine approved production bytes in test storage, and disables live networking. It demonstrates four stages: a two-copy personalised nursery print with its digital sibling excluded; duplicate confirmation plus a worker restart after acceptance with exactly one create; unpaid-to-paid lookup on the same supplier ID while Etsy remains undispatched; and a lost response hidden from lookup, held through repeated checks, then recovered by revealing the original reference. Nothing is sent to a live supplier, Etsy or R2, and no money moves.

For the browser journey with a prepared local fixture, sign in as owner, grant a named Operator at the selected shop, then open **Supplier submissions** in the Operator's second profile. Open the receipt, inspect its physical quantities/hash/destination/payment mode and confirm. Refresh while the worker is stopped to see the durable queue; start `npm run orders:worker` and reopen the same receipt for the recorded outcome. **Check this supplier order and payment** retrieves payment against the same ID. Revoke the shop grant in the owner profile and try the already-open form again: the server denies the request. Use fixtures for this walkthrough so no real order is released.

Focused regression commands, after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/supplier-order-provider.test.ts tests/supplier-orders-logging.test.ts tests/supplier-orders-migration.test.ts tests/supplier-orders.integration.test.ts
```

Verification for PP-034: final-source `npm run lint`, `npm run typecheck` and `npm run build` passed. **25 feature checks** passed (17 integration/migration/logging checks and 8 provider checks), plus **60 predecessor checks** across supplier capabilities/connections, order readiness, buyer proofs and receipt ingestion: **85 automated checks total**. The final-file regression uses an 86,604-byte base print, a separately signed-off 97,280-byte option limit and the actual 107,957-byte personalised production PNG. The base mapping remains eligible, but release review and confirmation block the larger final file before an intent or supplier POST is created. The disposable four-stage CLI walkthrough also passed.

The production-build native browser run passed **14 checks**, including six responsive checks at 360px/1280px, with six screenshots and no browser errors. It used the actual separate orders-worker command, genuine receipt/mapping/proof records and the real private storage adapter against local fixture HTTP services. Three independent intents produced exactly three fixture supplier orders; timeout recovery and repeated checks did not add another create. Six file deliveries matched the approved hashes. Payment refresh retained the supplier ID and Etsy's undispatched state. Scoped grants, keyboard confirmation, cross-workspace denial and revocation from an open form passed. Browser, web server, worker, HTTP fixtures and disposable databases were cleaned up. No live supplier credentials, orders, charges, Etsy writes or live R2 operations were used. The full repository-wide test suite and live provider verification were not run; your working database was not migrated.

Changed-file map: `lib/supplier-orders/` contains access, review, provider, exact-file capabilities and the durable worker; `components/supplier-orders/`, the workspace submission/access pages and their APIs provide the flow; seller layout/navigation and order/connection links expose it; `lib/order-readiness/data.ts` reads the separate supplier state; `scripts/orders-worker.mjs` services persisted intents; Prisma schema/migration, `next.config.ts`, focused fixtures/tests, `scripts/demo-supplier-orders.mjs`, its npm command and this documentation complete the change.

## PP-035: Production tracking and confirmed Etsy dispatch

From **Supplier submissions**, open a confirmed supplier order and choose **Production and tracking**. The same shipment summary appears on the owner's order detail and the scoped Operator release view. The workspace, local shop, Etsy receipt, saved supplier ID and PP-034 external reference stay visible. Each parcel shows its physical line quantities, carrier, tracking, inspected evidence, dispatch/delivery dates and separate Etsy update status.

The existing `npm run orders:worker` polls confirmed PrintShrimp IDs every 30 minutes. **Check production and tracking** queues the same bounded read; it does not bypass the polling interval. The durable queue survives a closed browser or worker restart. Paid, In production and Label created remain distinct from confirmed dispatch. A failed check records its own time and safe error while retaining the last confirmed facts. Delayed lower-stage observations cannot erase dispatch history. A supplier cancellation, reshipping, changed tracking or failed current check holds new Etsy updates for resolution.

### Confirm parcel contents and handle split shipments

PrintShrimp's documented API returns order-level `tracking` and `tracking_courier`, without parcel IDs or item/quantity allocation. DoodleFleet shows those facts as order-level evidence and does not invent a parcel mapping. An authorised person records the actual package reference, exact transaction-line quantities, check time and supporting supplier/carrier reference. Select **Outstanding / label created** when dispatch or tracking is incomplete. Confirming **Dispatched** requires an explicit evidence action. Quantities must be whole numbers, within the exact submitted physical lines, without overlapping allocations. Digital downloads are excluded. A repeated request retains the same parcel; an unfenced correction creates a recorded revision under its stable reference.

For two parcels, record the first dispatched quantity and the second outstanding quantity. Both remain visible with their own next action. Etsy's tracking endpoint marks the whole receipt shipped and cannot select a subset of transaction quantities. Therefore every physical quantity must have confirmed dispatched coverage before any new tracking notification. Once the complete split has shipped, each distinct parcel can have one update. Duplicate canonical carrier/tracking references are rejected; updates for one receipt are serialized, and an uncertain sibling outcome holds further updates.

Delivery requires its own **Record explicit delivery evidence** action with a dated carrier confirmation. PrintShrimp's `completed` tick, payment, label creation, dispatch and an Etsy tracking record never count as delivery. Earlier parcel revisions and decisions remain in the production/tracking history.

### Authority, consent and one notification per shipment

An owner or an Operator with a current PP-034 shop grant can inspect and poll its tracking. To confirm parcels or notify buyers, the Operator also needs a separate owner-issued **tracking-update grant** for that shop, with expiry and a recorded responsibility reference. Manage it under **Connections → Authorised tracking updates**. Membership, both grants and expiry are rechecked on writes and queued execution. Ordinary workspace membership or a platform Admin role alone grants no order access.

The merchant owner must separately choose **Authorise Etsy tracking updates** on that shop's Connections screen. This requests `transactions_w`, retaining existing authorised scopes. It uses the existing single-use consent, verified Etsy identity, shop confirmation, token encryption and refresh flow. A failed/cancelled consent leaves the working connection intact. No shop automatically inherits write consent from order reads or supplier submission permission.

The deployment must also have Etsy's actual approval for the restricted `createReceiptShipment` endpoint. Configure `ETSY_APP_APPROVED_SCOPES` to include the genuinely approved `shops_r transactions_r transactions_w`, and record both `ETSY_SHIPMENT_ENDPOINT_APPROVAL_REFERENCE` and `ETSY_SHIPMENT_ENDPOINT_APPROVED_AT` (YYYY-MM-DD). Blank endpoint approval is disabled. Existing `ETSY_CLIENT_ID`, `ETSY_SHARED_SECRET`, stable `ETSY_TOKEN_ENCRYPTION_KEY`, registered HTTPS callback and app-access restrictions remain required. These settings record external approval; setting them cannot obtain it. A real endpoint `403 Unauthorized` remains an explicit hold and preserves available read access.

After all blockers are resolved, choose **Confirm tracking on Etsy** for the parcel and explicitly acknowledge the buyer notification. The server pins the reviewed parcel revision, exact carrier/tracking, receipt, shop connection and actor grants in one durable outbound intent. The worker first reads Etsy's current receipt and complete physical transaction identities/quantities. An existing matching tracking record is confirmed with zero POSTs. Unrelated or ambiguous remote tracking is held for review. Direct Etsy fulfilment, changed/unknown routing, cancellation, missing tracking, partial coverage, stale evidence or lost authority blocks the update before sending.

A reopened or changed personalised production proof also holds new notifications: it must still approve the exact version, render reference and hash pinned to the supplier order. New artwork cannot silently replace that already-sent file. Resolve the original supplier order externally with the recorded owner/fallback, using manual Etsy reconciliation when needed; retain its earlier shipping facts and approval history.

A persisted send-start fence precedes the POST. A timeout or restart reads back that same receipt, carrier and tracking. One matching Etsy shipment records confirmation and its external shipment ID. An inconclusive result becomes **Needs reconciliation**; retry only reads and never blindly repeats the buyer notification. Unsent held work can be corrected and explicitly reconfirmed using the same intent. Fenced contents remain immutable. A confirmed shipment records Etsy's acceptance, not independent delivery of the notification email. Readback remains available after a later proof hold because it cannot send a replacement notification.

### Verified provider capabilities

Checked against current official documentation on 3 December 2026:

- PrintShrimp [API Reference](https://printshrimp.com/blogs/ai-agents/api-reference), [Orders](https://printshrimp.com/blogs/ai-agents/orders) and [Sell Prints Anywhere](https://printshrimp.com/blogs/ai-agents/sell-prints-anywhere): exact saved-ID/reference lookup, order-level status/tracking, 30–60 minute polling and no webhooks. The documented API provides no parcel-to-line mapping. API-created orders need their own marketplace tracking update. Unknown status values are treated conservatively; the filed-away `completed` flag is not delivery evidence.
- Etsy [Fulfillment Tutorial](https://developers.etsy.com/documentation/tutorials/fulfillment/) and [createReceiptShipment reference](https://developers.etsy.com/documentation/reference/#operation/createReceiptShipment): the restricted endpoint requires separate app approval plus merchant `transactions_w`. Each successful POST can notify the buyer and marks the receipt shipped. The current reference accepts JSON carrier/tracking; it documents no idempotency key or partial transaction-quantity selector. Exact receipt reads expose shipment IDs, carrier/tracking and notification timestamps for readback. Royal Mail's documented carrier value is `royal-mail`; a supported carrier name does not itself prove delivery or rich tracking updates.

All implementation verification uses fixture clients. Live endpoint approval, real supplier tracking and actual buyer notifications require separate credentialed verification and were not exercised here.

### Migration, worker and shortest local walkthrough

The named additive migration is **`20261203120000_supplier_tracking_dispatch`**. It adds shop dispatch grants, durable tracking state, parcel evidence, append-only observations and outbound Etsy intents, with workspace/scope, allocation, immutability and send-fence guards. Existing PP-034 supplier IDs, approved production references, buyer decisions and receipts are preserved. Apply the checked-in migration without a migration-name prompt:

```powershell
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

In a separate terminal, using the same server configuration:

```powershell
npm run orders:worker
# One worker cycle:
npm run orders:worker -- --once
```

Use that command for the existing separate Railway orders-worker service as well. Tracking polls need the existing encrypted PrintShrimp account and stable credential encryption key; Etsy updates use the existing encrypted shop connection and the approval/consent settings above. No new provider credential secret is introduced. Do not use a real shop to run the fixture walkthrough:

```powershell
npm run demo:supplier-tracking -- --smoke
```

The disposable walkthrough creates and removes its own PostgreSQL database and disables live networking. It follows a real fixture PP-034 order through paid/production/label with zero Etsy writes, confirmed parcel coverage and a single accepted update, restart recovery, a split held until both parcels ship, and an accepted-but-lost response recovered through readback without another notification. It creates no live order, charge or buyer email.

For the browser flow with fixture data, open the order's tracking screen, queue a supplier check and inspect its saved status. Record the package reference, exact quantities and dated dispatch evidence. Confirm the Etsy update, run the orders worker and refresh to see the external shipment ID and confirmed outcome. Add a second outstanding parcel to demonstrate the partial-dispatch hold. In an Operator profile, repeat after the owner grants both shop fulfilment and tracking authority; revoke tracking authority while its form is open and verify the next save is denied.

Focused checks, after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/etsy-shipment-provider.test.ts tests/supplier-tracking-logging.test.ts tests/supplier-tracking-migration.test.ts tests/supplier-tracking.integration.test.ts
```

Automated verification for PP-035: final-source `npm run lint`, `npm run typecheck` and `npm run build` passed. **155 checks passed**: 17 focused integration/migration/logging checks, 22 new/retained provider checks and 116 predecessor regressions. Coverage includes genuine PP-034 migration preservation/replay/schema comparison, raw SQL writes denied without authenticated mutation context, exact new-versus-pre-existing notification audit evidence, duplicate/concurrent updates, split holds, delivery evidence, changed ownership, membership/grant revocation, proof corrections and readback after a later hold. The disposable four-stage demo also passed. All test databases were removed. Your working database was not migrated. The repository-wide suite and live supplier/Etsy verification were not run; no real buyers were notified.

Native production-build verification passed **16 stage/split/recovery checks plus 7 targeted security checks**, including responsive layouts at 360px/1280px, real application merchant consent and the actual separate orders-worker command against local HTTP transports. Paid/production/label made zero Etsy shipment writes; complete parcel coverage enabled one update per parcel, duplicate confirmation and lost responses caused no duplicate notification, partial/missing tracking stayed held, and exhausted polling failures retained prior facts. The targeted run verified Owner keyboard revocation, an already-open Operator notification request denied with 403, foreign-workspace denial and surviving read-only reconciliation with zero additional shipment POSTs. Revoking a dispatch grant removes notification authority; a separate valid read grant can still reconcile an already-fenced outcome without sending anything. No browser errors were recorded. Browser, server, worker, HTTP fixtures and databases were cleaned up.

Changed-file map: `lib/supplier-tracking/` holds scoped tracking, parcel evidence and the durable poll/dispatch worker; `lib/etsy/shipment-provider.ts`, Etsy config/connections/commands and `.env.example` add separately approved shipment consent and readback; `lib/supplier-orders/provider.ts` retains documented tracking evidence; `components/supplier-tracking/`, the order tracking and shop grant pages and their APIs provide the flow; order/release/connection links, seller navigation and log exclusions expose it; Prisma schema/migration, `scripts/orders-worker.mjs`, fixtures/tests, the disposable demo, npm command and this documentation complete the change.

## PP-036: Customer questions, incidents and replacement decisions

Open **Customer cases** in the seller menu. Its workspace queue shows the shop, responsible case owner, response/follow-up deadline, status and next action. **Assigned to me** and **Overdue replies**, plus shop/status filters, remain in the URL. Deadlines are timestamps: an unresolved case is overdue only after its deadline passes. A case owner is the person responsible for the next action; the merchant remains the workspace owner. A revoked/expired assignee stays in history and the queue identifies the need for reassignment.

Choose **Open a customer case** for a shop-only pre-sale enquiry. It creates no order or artificial listing. From an existing receipt, physical line or **Production and tracking** parcel, follow the case link to keep the original shop, sale and affected shipment in context. Known split shipments require the exact line and parcel; quantities are checked against the recorded allocation. An order without a recorded parcel can still have a case, with that absence shown explicitly. A later replacement can select its exact original line/parcel without replacing the case or inventing shipping evidence.

### Access, work assignments and history

The verified workspace owner can manage cases. For an Operator, open the queue's **Manage access** link for the shop and grant named customer-case access with expiry and a responsibility reference. This is separate from ordinary draft/task membership and PP-034 fulfilment access. It permits that shop's customer enquiries, recorded replies and private case evidence. It does not authorise replacement approval, supplier submission, refunds or buyer messaging. Membership, the shop grant, expiry and current account authority are rechecked on every protected operation. An open form loses permission on the next request after revocation.

Each case has one real PP-004 response task, assigned to the responsible person. Its deadline, state and next action follow the canonical case. Case work is filtered by the same current shop grant in My work, Home attention and counts; an ungranted Operator cannot infer private case or replacement totals. Ordinary task completion cannot resolve a case or approve a reprint. Follow the task link to the private case. Resolving and reopening retain that same case/task and its history.

The original enquiry remains separate from **Internal notes** and **Buyer reply records**. Saving a reply creates an explicitly **unsent draft**. To record a reply actually sent manually, inspect its saved wording, choose the permitted channel (including manual Etsy), enter the actual sending time and conversation/message reference, explicitly confirm that wording was sent, and set the next status, action and follow-up deadline. DoodleFleet records the authenticated sender and server recording time; it makes no messaging call and does not independently prove external delivery. Sent wording freezes; a new message needs a new draft. Assignment names, previous draft wording, sending references, evidence, decisions, resolutions and reopening reasons remain in history.

Resolve the case with a reason and optional evidence references. Reopening requires an active responsible person, next action, deadline and reason. It reopens the existing record and creates no replacement or supplier order. Historical replies, photos, decisions and closure events remain retrievable. A resolved case must be reopened before new edits, uploads or replacement decisions.

### Private damage photos and exact replacement approval

Case evidence uses the existing private R2 adapter with immutable `case-evidence/` keys, not the public artwork library. Upload PNG/JPEG photos up to **10 MiB and 50 million pixels**. The server checks authority before consuming the bounded upload, fully decodes the image, derives dimensions/checksum from the original bytes, conditionally writes the private file and verifies the retained bytes before marking it complete. Interrupted/failed attempts remain incomplete and can be retried with the unchanged photo; a new failed photo cannot replace earlier evidence. Browser upload/delete capabilities cannot overwrite these final keys.

Every preview/download rechecks authority before and after the private read and verifies its SHA-256. A named replacement reviewer can read only the completed evidence IDs pinned in that exact proposal, not other photos, notes or replies in the case. Current membership and request authorisation are still required for historical reads. No storage credentials, private keys or capability URLs appear in client records or logs. Existing private R2 environment settings are reused; no new production secret is required.

For a damage case, choose **Propose a replacement**. Record the exact purchased line, original affected parcel, positive whole-number quantity, reason, selected completed evidence, total cost and currency. Blank cost means unknown; `0.00` means a known zero. A complete proposal needs cost/currency and evidence before review. Quantity cannot exceed the original line or affected parcel. Revisions preserve their source references and snapshot hash; changed quantity, cost, reason or selected evidence creates a draft needing a new decision while the earlier approval remains visible.

Request review by the workspace owner, or have the owner explicitly authorise a named current Reviewer for that exact proposal. A normal Operator cannot approve or appoint their own financial approver. The Reviewer opens the request through **Approvals** and sees the submitted source, quantity, total cost, reason and selected private evidence. They approve that version or request changes, recording the authenticated actor, server timestamp and decision evidence. PP-005 ApprovalRequest/events/notifications and a PP-004 approval work item are reused. Generic task/approval endpoints cannot bypass the case authority or exact-version checks. Repeated/conflicting decisions converge on one terminal result; stale tabs cannot approve a revised quantity or cost.

This ticket records replacement consent only. It sends no buyer message, places no PrintShrimp order, charges no account and creates no refund. A later fulfilment workflow must explicitly consume the intended approved revision and perform its own release checks.

### Migration and shortest local walkthrough

The named additive migration is **`20261203180000_customer_cases`**. It adds seven scoped grant/case/history/reply/evidence/replacement/revision tables, extends existing task and approval kinds, and adds authority, scope, immutability, idempotency and exact-decision guards. Existing PP-035 receipts, parcels, production references, tasks, approvals and evidence are preserved. Apply the checked-in migration without an interactive name prompt:

```powershell
npm run db:migrate:deploy
npm run db:generate
npm run dev
```

Customer-case recording and approvals run in ordinary server transactions; no new worker is needed. For a reproducible walkthrough with no live credentials or operations:

```powershell
npm run demo:customer-cases -- --smoke
```

This creates and removes its own local PostgreSQL database and stores photos in fixture storage. It demonstrates an assigned A3 light-oak pre-sale enquiry with an unsent draft and explicit manual Etsy reply record; a genuine Kingfisher line and its delivered parcel with a private damage photo; one-copy replacement approval at **GBP 11.00**; a changed quantity/cost requiring a new revision; and resolve/reopen retaining one case, one response task and one replacement record. Supplier/marketplace/message call counts are captured before PP-036 and stay unchanged during the case workflow.

For the browser walkthrough with fixture data, grant an Operator case access from the owner profile. In the Operator profile, open the delivered Kingfisher parcel's case link, identify the damage, assign the response and upload a photo. Propose one copy at GBP 11.00 and request review. In the owner or explicitly authorised Reviewer profile, open **Approvals**, inspect the exact parcel/photo/quantity/cost and approve. Refresh the case to retrieve that decision. Revise the quantity to see a new unapproved version, then resolve and reopen the same case with a named next owner and deadline. The sibling parcel and earlier approval remain unchanged.

Focused checks, after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/customer-case-evidence.test.ts tests/customer-case-evidence.integration.test.ts tests/customer-case-filters.test.ts tests/customer-cases-logging.test.ts tests/customer-cases-migration.test.ts tests/customer-cases.integration.test.ts
```

Verification for PP-036: `npm run lint`, `npm run typecheck` and the final-source `npm run build` passed. **132 automated checks passed**: 13 case integration/migration/logging checks, 6 private-evidence database lifecycle checks, 9 photo/storage checks, 1 queue-filter regression and 103 predecessor checks covering tasks, Home, approvals, order readiness, proofs, supplier submissions and tracking. Genuine PP-035 records survive migration and replay with no schema drift. The Home privacy regression uses an otherwise empty workspace with a genuinely ingested unmatched receipt: private replacement history stays invisible to an ungranted Operator; grant/assignment reveals case work and revocation hides it again. Overdue/status filters intersect correctly, including an empty Resolved + Overdue result. The four-stage disposable CLI walkthrough passed. Your working database was not migrated.

The production-build native browser journey passed **18 checks**, including nine viewport checks at 360px/1280px, with nine screenshots and no browser errors. It verified Owner shop grants, Operator pre-sale draft/manual-sent records, exact Kingfisher parcel targeting, real multipart private upload and checksum-verified retrieval, a named Reviewer's access to only the selected photo, exact approval, changed quantity/cost with stale decision rejection, resolve/reopen without duplicate records, and revocation/cross-workspace denial. It made zero supplier, Etsy or buyer calls and created no new orders. All browser/server/HTTP fixtures and test databases were cleaned up. The full repository-wide suite, live R2 verification and external buyer/supplier operations were not run.

Changed-file map: `lib/customer-cases/` contains access, case/reply/replacement services, real task/approval adapters and private evidence; `components/customer-cases/`, the case/queue/review/shop-grant pages and their APIs provide the journey; seller layout/navigation and order/parcel links expose it; existing task/approval/Home modules enforce private counts, canonical actions and safe deep links; the R2 adapter adds the private evidence prefix; Prisma schema/migration, `next.config.ts`, fixtures/tests, the disposable demo, npm command and this documentation complete the change.

## PP-037: Cancellation and refund decisions

From an Etsy **Order detail** or its **Submit to PrintShrimp** view, open **Cancellations and supplier stops**. Select exact lines and positive whole-number quantities, or cancel all remaining quantities, record a reason and optionally link an existing customer case for that exact sale. The same cancellation record is linked from that case and the order. Purchased transaction quantities, personalisation inputs, approved files and earlier decisions remain unchanged.

The verified owner or an Operator with the existing explicit, unexpired **shop fulfilment grant** can record operational cancellation and manual supplier-stop evidence. Ordinary workspace membership, Admin status and a customer-case grant alone confer no fulfilment authority. Case access remains a separate grant. The workspace owner records supplier-cost/recovery risk and external buyer refund outcomes. Refund approval uses a real PP-005 request: Owner by default, or a named current Reviewer explicitly authorised by Owner for that exact proposal. An Operator cannot approve a refund. Each page, API, decision and worker fence rechecks current authority.

### Unsent copies and submissions already in flight

The immutable cancellation ledger immediately holds the selected quantities. PP-032 displays held and remaining copies separately; unrelated line holds keep their own state. Before its irreversible send fence, the PP-034 worker can strictly subtract cancelled copies from the original reviewed payload. It preserves the reviewed consent and pins the exact reduced payload, file hashes and cancellation fingerprint in a companion record. If cancellation arrives while a payload is being prepared, it is rebuilt before sending. No changed destination, replacement file, supplier mapping or additional quantity is approved by this reduction.

After a send fence exists, cancellation never clears it or sends a second create request. The operator must reconcile the original PP-034 reference. Once the supplier ID is known, request a stop through the supported external channel, then record its actual time/reference and the supplier's pending, accepted or refused response with evidence. If the supplier is paid or in production, the owner records what work can still be stopped, the affected cost, currency and what recovery is unknown, requested, confirmed or not recoverable. Earlier responses and assessments remain in history. A recorded supplier acceptance is merchant-reported evidence; it does not independently stop production or refund a buyer. Whole-receipt Etsy tracking remains held if cancelled/unfulfilled quantities cannot safely be represented.

### Buyer refunds are separate financial records

Open **Buyer refunds and remaining balance**. The ledger shows the original paid amount, recorded refunds, outstanding reservations, unmatched Etsy refund evidence and remaining/available balance. Currency-specific minor units are calculated exactly from Etsy's retained amount/divisor. Unknown payment evidence blocks financial approval; a known zero is distinct from missing data.

Save a full or partial proposal with affected lines, quantities and reason, then request exact-version approval. Changes create a fresh revision; previous decisions remain history. Pending/approved proposals and uncertain external outcomes reserve the balance, including under concurrent requests. After approval, the owner completes the supported external refund manually and records the stable channel refund reference, actual completion time and evidence. If its outcome is uncertain, record uncertainty and check that original reference before retrying. Reconciliation either confirms the original refund or establishes that it did not complete. No screen in this ticket sends money.

Stable request keys and database-unique shop/channel/refund references make repeated confirmations safe. Replaying a reference cannot add another ledger refund or create a replacement. A separate legitimate partial refund uses its own proposal/reference and must fit the remaining unreserved balance. Resolving/reopening a customer case creates neither a refund nor a reprint.

PP-031 receipt ingestion retains refund observations through the same ledger. Etsy's documented receipt refund data contains amount, time and status but no stable refund identifier. The implementation retains an order-independent multiset snapshot, never invents an identifier from an array index, and conservatively holds unmatched external amounts. For an already-completed external refund with no local proposal, the owner can record its original reference, exact amount and evidence as a historical fact; this creates no retrospective approval or provider request. Owner reconciliation explicitly matches an observation to confirmed manual references so the same money is not counted twice. Earlier uncertainty, evidence, decisions and reconciliations remain visible after refresh.

Verified capability sources: [PrintShrimp API reference](https://printshrimp.com/blogs/ai-agents/api-reference) explicitly excludes editing/cancelling orders after creation and payments; [Etsy's Payments tutorial](https://developers.etsy.com/documentation/tutorials/payments/) describes read-only financial access, and its [official OpenAPI schema](https://www.etsy.com/openapi/generated/oas/3.0.0.json) documents receipt refund observations. This implementation adds no unverified stop/refund endpoint and needs no new provider credentials.

### Migration and safe local walkthrough

The additive migration is `prisma/migrations/20261204010000_order_cancellations_refunds/migration.sql`. It adds cancellation quantities/events, supplier-stop/cost evidence, a frozen effective-send companion and refund revision/execution/observation/reconciliation records, with scope, immutability and authenticated-context guards. Apply committed migrations rather than creating a new migration name:

```powershell
npm run db:migrate:deploy
npm run db:generate
```

No reset is needed. Use the intended local `DATABASE_URL`; the verification fixture creates/removes its own disposable database and does not migrate your working data.

```powershell
npm run demo:cancellations -- --smoke
```

The fixture demonstrates a queued mixed order with one cancelled line and an unaffected line sent once; then a GBP 40.00 in-production sale, refused supplier stop, owner-attested unrecoverable cost and an exactly approved GBP 10.00 manual Etsy refund. It replays the refund reference, reopens the same case, verifies GBP 10.00 refunded / GBP 30.00 remaining with no reprint, then records a distinct legitimate partial refund. All Etsy, PrintShrimp and private-storage responses are local fixtures; no real stop, order, message or money movement occurs.

In two browser profiles with disposable fixture records: grant the Operator shop fulfilment access (and separate case access if using the case link). In the Operator profile, open the mixed order's cancellation page and hold only the nursery line. Run the existing separate worker with fixture clients and confirm only the other line was submitted. For the production sale, record the external stop request and refused response. In the Owner profile, attest the unrecoverable supplier cost, open Buyer refunds, propose GBP 10.00 and approve its exact revision. Record the fixture external reference and actual completion evidence; refresh to see GBP 30.00 remaining. Repeating that reference or reopening the case leaves the total unchanged. An ordinary Operator's direct financial decision is denied.

The application commands remain `npm run dev` and, in a separate terminal, `npm run orders:worker`. These ordinary commands use your configured providers; use the disposable fixture command above for a money-free verification path. This ticket adds no automatic supplier stop or refund worker.

Focused verification after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/order-refund-policy.test.ts tests/order-refunds-edges.integration.test.ts tests/cancellation-quantity-boundaries.integration.test.ts tests/cancellations-logging.test.ts tests/cancellations-migration.test.ts tests/cancellations.integration.test.ts
```

`npm run lint`, `npm run typecheck` and the final-source `npm run build` passed. Automated fixture verification passed **164 checks**: 19 cancellation/refund integration, migration and logging checks; 11 financial edge/money checks; 4 digital/partial-quantity/cost checks; and 130 related regressions across receipts, readiness, proofs, supplier submission/tracking, cases, tasks, Home and approvals. Coverage includes genuine PP-036 migration/replay/schema comparison; both sides of the send fence; concurrent refunds and stable references; case reopening without a reprint; explicit external-observation reconciliation; same-timestamp decisions ordered by audit sequence; original purchased quantity after Etsy reports zero; and revoked/cross-workspace access. The four-stage `demo:cancellations -- --smoke` also passed. All automated-check databases were removed. Your working database was not migrated, and no live order, stop, buyer message or refund was sent. The complete repository-wide test suite and live-provider verification were not run.

Production-build browser verification passed **17 checks**, with nine screenshots at 360px/1280px and zero browser errors or horizontal overflow. Isolated Owner, Operator and foreign-seller contexts exercised keyboard cancellation, the actual fixture worker's safe subset, shared case/order links, supplier refusal, Owner cost evidence, exact refund approval, manual external completion, the full-order GBP 40.00 / GBP 10.00 / GBP 30.00 summary, stable-reference replay, case resolve/reopen, an already-open revoked form and foreign-workspace denial. A same-minute timestamp defect found in the first run was fixed: UTC controls now retain seconds/milliseconds instead of rounding an external action before its original submission. The successful retest used native keyboard entry for these exact timestamps. Browser, Next server, worker, HTTP fixtures, private fixture bytes and disposable databases were all cleaned up.

Changed-file map: `lib/order-cancellations/` and `lib/order-refunds/` contain scoped services, immutable evidence and financial decisions; `lib/supplier-orders/cancellations.ts` plus the existing worker/artwork/tracking/readiness modules enforce quantity holds; `components/order-cancellations/`, `components/order-refunds/` and workspace order/case/API routes provide the flow; approval/task/Home adapters retain private authority; Prisma schema/migration, fixtures/tests, the demo command and this documentation complete the change.

## PP-038: Income, charges and reconciliation

Open **Transactions and reconciliation** in the seller menu, or follow **Income, charges and contribution** from an order. `/transactions` opens the personal or first authorised workspace; explicit pages remain under `/workspaces/[workspaceId]/transactions` and `/workspaces/[workspaceId]/orders/[orderId]/transactions`. Each view identifies the workspace, shop and receipt. Order detail links to the individual source entries as well as the contribution view.

### Sources, estimates and confirmed amounts

**Reconcile existing records** uses the saved PP-031 receipts, PP-023 purchase-time pricing versions, PP-037 confirmed refund executions and PP-036 replacement decisions. It makes no new Etsy or PrintShrimp request. Saved original transaction prices and purchased quantities supply gross item sales; the original discount, buyer postage, supplied tax and gift-wrap values remain separate. Gross, discounted subtotal and the paid total must reconcile. Unsupported amounts, inconsistent totals and ambiguous sales-tax/VAT combinations produce an explicit exception rather than guessed income.

Marketplace fees and supplier charges are recorded from a statement, invoice or merchant evidence, with a stable entry reference, currency, actual occurrence date and a separate server recording time. PP-034's paid/production status contains no documented charge amount, so it never creates a supplier expense by itself. An Operator must explicitly distinguish **Confirmed amount** from **Estimate only**. A known zero is valid; a blank estimate is missing information. Manual income and buyer-refund rows are protected so they cannot duplicate canonical receipt/refund money.

The contribution is gross item sales minus discounts, plus buyer-paid postage/other buyer income, less marketplace fees, supplier production, supplier postage, confirmed refunds and incurred reprints. Tax collected is displayed as pass-through and excluded from merchant contribution. A tax-bearing refund without an exact tax/merchant split keeps the result incomplete. Every currency has its own subtotal; this story infers no exchange rate or combined multi-currency profit.

Pricing records are estimates, not paid charges. Their captured version, effective date, quantities and assumptions remain visible after a real bill arrives. An actual charge replaces the covered estimate in the provisional calculation; it is counted only once in confirmed contribution. Quotation history is retained, but alternative forecasts are not summed as extra costs. Comparisons use forecasts issued by the actual charge's date, so a later quote cannot rewrite an earlier variance. Stored PP-023 per-unit postage assumptions remain per-unit; the application never invents a shared-shipping group from similar values.

A missing expected actual cost makes contribution **Incomplete**, even if its estimate is known. The order view names the missing category and source reference and offers the recording/reconciliation action. Draft or merely approved refunds have no confirmed financial effect; uncertain refunds remain a blocking exception. Only PP-037 confirmed external outcomes create actual refund entries, with their original channel reference and completion date. Unattributed Etsy refund observations remain open until their exact references are reconciled through PP-037. Reprint approval creates only an estimate; recording an actual reprint charge requires its exact approved replacement revision. Earlier decisions, estimates and actual costs remain retrievable.

### Matching and allocation

Each entry retains its source identity, amount, currency and occurrence date. Re-importing the same facts, including concurrently, returns the existing entry and adds no second financial effect. Distinct fee or partial-refund references remain distinct. A conflicting amount for an existing reference is rejected while the original record remains available for review. Supplier statement references are also unique across shops in the workspace so one shared account invoice cannot be entered again against a second shop.

An entry can name an exact local order/line or supply its saved supplier submission reference, supplier order ID or Etsy transaction ID. Automatic matching checks the workspace and shop and accepts only one consistent match. Missing, conflicting or ambiguous identifiers leave the charge unallocated with a next action. A similar title is insufficient.

Open an unallocated entry, check the original reference, choose the exact order and optional line, record the reason and confirm its allocation. An exact receipt/local-reference lookup makes older orders available beyond the recent selector. Reassignment creates an immutable new allocation revision; optimistic checks reject a stale form or competing decision. Earlier allocations, actors, times and reasons remain in history. Original automatic-match warnings remain visible as history after an explicit allocation resolves them.

A **Combined supplier charge** is one parent amount. Allocate its full production/postage breakdown, possibly across several orders in the same shop. The parts must sum exactly to the parent, including under direct SQL checks, and attribute rather than duplicate that expense. Each order counts only its attributed portion. Historical parts cannot acquire a zero-valued component that silently clears another cost without a new decision. Cross-shop invoices remain for manual review; this slice does not split one parent invoice across shops. Actual reprints are recorded separately against the approved replacement revision.

Shop, order, currency, category, view and result page remain in the URL. The ledger uses database counts and 100-entry pages; recent order contribution previews are labelled and bounded. **Unallocated**, **Estimates** and **Needs reconciliation** expose work to resolve without confusing an empty queue with a filtered result.

### Financial access

The verified workspace owner has access. To delegate, choose a shop in the financial view and open **Manage financial access**. Grant a named current Operator access with an expiry and a financial responsibility reference. Ordinary membership, platform Admin, customer-case access and supplier fulfilment access alone grant no financial access. Each page, API, source reconciliation and allocation rechecks the current session, membership, shop grant and expiry; revocation denies the next request from an already-open form.

This grant permits financial entry/reconciliation work for the named shop. It does not grant buyer addresses, private case photos, credentials, supplier submission, refund approval or money movement. A finance-only Operator opens the safe order financial view; private order/refund/case links still require their existing separate permissions.

### Migration and safe local walkthrough

The additive migration is `prisma/migrations/20261204030000_transactions_reconciliation/migration.sql`. It adds five models for shop financial grants, immutable entries, allocation revisions/parts and audit events. Database scope guards, stable-reference uniqueness and a deferred exact-sum check protect the financial records. Existing PP-037 tables gain no scalar columns.

```powershell
npm run db:migrate:deploy
npm run db:generate
```

Apply the committed migration; there is no new migration name to enter and no database reset. The disposable walkthrough needs no live provider credentials:

```powershell
npm run demo:transactions -- --smoke
```

It creates genuine pricing/receipt/refund/replacement fixture records and demonstrates:

| Entry | Confirmed effect |
| --- | ---: |
| Gross item sales | GBP 40.00 |
| Discount | -GBP 4.00 |
| Buyer-paid postage | GBP 3.00 |
| Marketplace fee | -GBP 2.00 |
| Actual production charge | -GBP 12.00 |
| Postage paid to supplier | -GBP 4.00 |
| Initial contribution | **GBP 21.00** |
| Later confirmed buyer refund | -GBP 5.00 |
| Later actual reprint cost | -GBP 6.00 |
| Final contribution | **GBP 10.00** |

The original buyer payment is GBP 39.00 after the discount and buyer postage; contribution deducts the merchant's costs separately. A GBP 11.00 production estimate remains beside the GBP 12.00 actual and GBP 1.00 variance. Replaying the actual bill adds nothing. Proposed/approved refunds and reprint approvals alone do not change confirmed contribution; confirmation and actual-cost evidence do. The sale, later refund and reprint dates all remain visible. The fixture removes its own database and creates no real order, charge, buyer message or refund.

For a two-profile browser walkthrough with disposable records, the Owner grants the Operator financial access to CosyHousePrints. The Operator opens Transactions, records the GBP 12.00 production bill and GBP 2.00 fee, then opens an unallocated GBP 4.00 supplier-postage entry and allocates it to the correct receipt. Open the order contribution to see GBP 21.00 and the retained GBP 11.00 estimate. The Owner separately confirms the existing GBP 5.00 refund through PP-037; record the GBP 6.00 actual reprint against its approved proposal. Refresh the order view to see GBP 10.00 and all three dates. Revoke the Operator's grant and retry from their open allocation form to see the denied write.

Focused checks after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/transaction-calculations.test.ts tests/transaction-sources.integration.test.ts tests/transactions-guards.integration.test.ts tests/transactions-logging.test.ts tests/transactions-migration.test.ts tests/transactions.integration.test.ts
```

`npm run lint`, `npm run typecheck` and the final-source `npm run build` passed. **133 automated checks passed**: 12 financial API/integration/migration/logging checks, 5 raw database guard checks, 12 contribution/forecast checks, 7 genuine-source checks and 97 related regressions across pricing, receipts, supplier submission, customer cases and cancellation/refund records. The final-calculator acceptance run and the four-stage `demo:transactions -- --smoke` also passed. All automated-test databases were removed; your working database was not migrated. No live order, charge, message or refund was made. The full repository-wide test suite and live-provider verification were not run.

Final production-build browser verification passed **16 checks**, with seven screenshots at 360px/1280px and no browser errors, horizontal overflow or external requests. Owner, finance-authorised Operator and foreign-seller contexts exercised keyboard entry, the GBP 11.00/GBP 12.00/GBP 1.00 comparison, unallocated-postage matching, GBP 21.00 then GBP 16.00 then GBP 10.00, all three actual dates, order-detail entry links, grant revocation against an already-open form and foreign direct-read/reassignment denial. Income, tax and refund rows show confirmed facts without misleading missing-estimate labels; cost rows retain the appropriate comparison. Browser, server, temporary profiles, private fixture bytes and disposable databases were cleaned up.

Changed-file map: `lib/transactions/` contains exact source adapters, calculations, access checks, entry/allocation services and HTTP transport; `components/transactions/` plus the workspace ledger, entry, order-financial and shop-grant pages/APIs provide the journey; seller layout/header/navigation and order summaries expose the new view; Prisma schema/migration, fixtures/tests, `scripts/demo-transactions.mjs`, the npm command, log exclusions and this documentation complete the change.

## PP-039: Reconcile and export a period

Open **Transactions and reconciliation > Period report and CSV** in the active workspace. The report at `/workspaces/[workspaceId]/transactions/report` defaults to the current **Europe/London** calendar month. Choose inclusive From/To dates, shop and currency; reporting category, entry type, evidence/exception and existing order filters can narrow the result further. Filters and page number stay in the URL. The heading shows the exact date range and reporting time zone. London midnight boundaries include complete days across daylight-saving changes.

The report uses each immutable entry's transaction date (`occurredAt`), never its import date or the original order's date for a later refund. Merchant trading, payout movements and DoodleFleet service charges have separate signed subtotals, with a separate subtotal for each currency. No exchange rate or combined-currency total is inferred. Payout received in bank is positive in the payout category; payout returned to the marketplace is negative. Recording either movement or a service charge only records external evidence and does not transfer money.

The page, JSON report API and CSV use the same server-authorised row projection and integer-minor-unit calculation. Current allocation components represent a combined supplier charge once, without also adding its parent. When filtering to an order, only that order's attributed share is included. As in PP-038, an unmatched actual trading charge stays visible as an exception and is excluded from confirmed trading until explicitly reconciled. Estimates, unknown expected costs and pass-through tax are labelled and excluded from confirmed totals. The retained entry and its allocation history remain accessible from each row; matched rows also link to the original order's financial records. Saved-source exceptions are labelled separately from dated period postings.

Choose **Trace this total to its entries** to see the category/currency rows behind a subtotal. **Download full filtered CSV** includes every matching row, including rows beyond the 100-row screen page. The export includes UTC transaction time, London reporting date, time zone, period, shop, reporting category, entry type, signed amount, currency, evidence status, inclusion flag, source, stable reference, order/line references, exception reference/reason and stable entry/row IDs. Sum only `included_in_confirmed_total=yes` rows within the same category and currency to reproduce the displayed subtotal. Null estimates have a blank amount, while a known zero is `0.00` for GBP. UTF-8 CSV uses a BOM, RFC4180 quoting and spreadsheet-formula protection for textual values; negative numeric amounts remain numeric.

Fresh verified-session and PP-038 exact-shop financial permissions apply to the report, JSON API and direct download. An Owner can report all their shops; an Operator needs an active, unexpired per-shop financial grant. Review permission, platform Admin status or ordinary membership alone provides no access. A foreign or revoked shop grant cannot be supplied in a direct export URL. Downloads are private/no-store and excluded by the existing financial-path request-log rules. No buyer address, supplier credential or private customer-case attachment is added to the CSV.

Apply the named additive migration without an interactive migration-name prompt:

```powershell
npm run db:migrate:deploy
npm run db:generate
```

Migration `20261204040000_transaction_period_reporting` extends existing ledger category constraints and guards for payouts/service charges and adds a workspace/shop/date index. It adds no tables or scalar columns and changes no historical entry, source reference or allocation. Payouts and service charges must be confirmed, shop-wide records and cannot be allocated to merchant orders. Your working database is not migrated by verification.

The shortest credential-free reproduction uses a disposable PostgreSQL database:

```powershell
npm run demo:transaction-period -- --smoke
```

The fixture disables live provider calls and checks the screen projection against an independently parsed CSV:

| Merchant-trading entry | GBP |
| --- | ---: |
| Gross item sale | 40.00 |
| Marketplace fee | -2.00 |
| Supplier production charge | -12.00 |
| Confirmed partial refund | -5.00 |
| Confirmed period total | **21.00** |

Explicit zero receipt components remain traceable. A payout movement and DoodleFleet fee have their own category totals and do not change GBP21. A second fixture order with its refund dated 1 January reports GBP26 in December and -GBP5 in January, retaining the original order reference. The fixture also checks an excluded estimate/unmatched charge, separate USD totals, and all 106 matching exception rows exported once while the screen shows 100. It removes its own data and makes no real purchase, charge or refund.

For a browser walkthrough using disposable data: open the active workspace's Transactions view, choose the shop and record the GBP2 fee and GBP12 actual supplier charge against the GBP40 fixture receipt. Record the separately completed GBP5 refund through the existing cancellation/refund workflow. Open **Period report and CSV**, choose the dates covering all four transactions and GBP, and verify GBP21. Follow **Trace this total to its entries**, open a retained entry/order, return with Back, then download CSV with the same URL filters. Select a narrower month to verify that a refund dated in the next month remains there. Record a payout or DoodleFleet fee from the ledger's **Record a financial entry** form without choosing an order; revisit the report to see its separate subtotal.

Focused regression commands after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/transaction-report-policy.test.ts tests/transaction-period.integration.test.ts tests/transaction-movements.integration.test.ts tests/transaction-calculations.test.ts tests/transactions.integration.test.ts tests/transactions-guards.integration.test.ts tests/transaction-sources.integration.test.ts tests/transactions-logging.test.ts tests/transactions-migration.test.ts
```

Verification: `npm run lint`, `npm run typecheck` and `npm run build` passed. **54 automated focused/regression checks passed** (43 shared calculation, report policy, original financial integration, source, database guard, logging and migration checks; six new period/API/export checks; five movement/constraint checks). The five-stage `demo:transaction-period -- --smoke` passed. The full repository-wide test suite was not run.

Final production-build browser verification passed **15 checks** with four screenshots at 1280px/360px: GBP21 trading, separate GBP20 payout and -GBP3 service totals, keyboard filters and visible download focus, URL persistence after refresh, all 121 filtered CSV rows exactly once, second-page independence, GBP26/-GBP5 refund periods with original order references, separate USD totals, exception trace links, foreign-shop export denial, revoked access from an open report and foreign-workspace denial. No horizontal overflow, browser errors or external requests were observed. Browser, app server, profiles, private fixture bytes and all disposable databases were cleaned up. No live integration or money movement was needed; the working business database was not migrated.

Changed-file map: `lib/transactions/report-policy.ts` owns calendar boundaries, row projection, exact totals and CSV; `report-service.ts` enforces financial scope and full-result retrieval; `report-http.ts` supplies authenticated private downloads and duplicate-filter rejection. Workspace report pages/APIs and `components/transactions/report.tsx` provide the view and trace links. Existing ledger policy/data/calculations/services/forms add separate movement categories. Prisma schema/migration, focused tests, fixture helpers, `scripts/demo-transaction-period.mjs`, its npm command and this documentation complete the change.

## PP-042: Activity and retention

PP-042 is an independently reviewable change on top of PP-039. It includes no PP-043 restore, export-package or offboarding implementation.

Open **Activity and retention** from the signed-in seller menu. `/activity` opens an authorised workspace; `/workspaces/[workspaceId]/activity` keeps the explicit workspace context. Owners can view safe activity metadata, filter by subject type/outcome and open an individual event. An Owner may give a named active Operator an expiring **history-read** grant. Ordinary membership and platform Admin status alone grant no history access. Retention policies, holds, deletion and history-grant management remain Owner-only actions.

The history queries existing canonical records with database counts and stable 100-row pagination. They show actor/principal, workspace, action, internal subject ID, exact version/reference where retained, server event time and outcome. Existing access, task, approval, proof, shop/connection, publication, sync, supplier submission/tracking, case, refund and financial records are reused. Related brief, service-plan, shop-checklist, catalogue, supplier and launch records are also included. Background writes retain the initiating actor from their pinned job/intent. A buyer decision identifies the proof-link principal and exact proof version, without copying the buyer's name or comment. Older records without a retained version are explicitly labelled as such.

Outcomes distinguish **Requested**, **Confirmed success**, **Failed**, **Remote outcome unknown** and **Held or retained**. Queuing, authorising, attempting or sending a request does not imply remote success. A rejected supplier request now records a safe `create_rejected` event; the existing conservative reference reconciliation and no-second-create fence remain in place. A missing paid-only supplier lookup still cannot prove that no pending order exists.

New append-only governance records capture history delegation/revocation, retention decisions and verified private artwork/case-evidence downloads. They accept safe identifiers and version/outcome metadata rather than payload JSON. The Activity DTO excludes buyer names/addresses, personalisation, approval notes, provider response bodies, credentials, private object keys and signed download URLs. Grant reasons and hold reasons are not copied into Activity events. Owner-only retention results retain the documented hold reason where needed to explain why disposal was prevented. Audit timestamps use transaction-local UTC so Date parameters remain exact across British Summer Time; reporting calendar zones elsewhere are unchanged.

Application logging excludes workspace and private legacy routes and all query-bearing request URLs. Server Function arguments and browser-to-terminal forwarding are disabled; the Better Auth logger is explicitly disabled. Existing workers keep their fixed, non-sensitive status/error messages. These settings do not alter the underlying private business evidence or authorised provider payloads.

Owners can configure four data classes and save a preview without deleting anything:

| Data class | Preview and disposal behaviour |
| --- | --- |
| Abandoned artwork uploads | Expired, unreferenced **staging bytes** become eligible after the configured cutoff and a minimum 24-hour post-expiry recovery period. Active leases, completed masters and documented holds protect them. |
| Completed artwork versions | Retained with a documented reference hold; immutable master/rights/downstream references require a separately reviewed disposal process. |
| Customer case records | Retained with a documented evidence hold; this control does not delete case records or inspection evidence. |
| Financial records | Retained with a documented history hold; original transaction/price/refund evidence is not deleted by this control. |

Each preview records its cutoff in UTC, policy period, candidate IDs, eligible/protected record counts and referenced-file counts. A separate confirmation starts a durable per-file deletion record. The server rechecks current Owner authority, the policy, references, completion leases and holds immediately before removal under the workspace lock. A hold placed after the preview is honoured and its reason is retained. Each file becomes deleted, held or failed; failed items can be retried on the same run while terminal results are preserved. Repeated clicks and concurrent retries do not count a completed deletion twice. An idempotent staging delete also recovers a crash after storage removal but before its database checkpoint. Upload metadata and audit evidence remain retained; completed originals are never removed.

Activity pages, direct event APIs and the actual private-file response all recheck current database authority. The private master and case-evidence download paths verify the retained bytes and recheck permission after storage returns. Revoking a workspace membership denies a previously issued workspace file URL on its next request and does not remove access to the person's other workspaces. Supplier-bound file capabilities also retain their existing exact-intent and current-authority checks.

Apply the two named additive migrations without an interactive migration-name prompt:

```powershell
npm run db:migrate:deploy
npm run db:generate
```

`20261204050000_audit_retention` adds history grants and append-only safe audit records. `20261204060000_governance_retention` adds retention policies, immutable previews, documented holds, deletion runs/items and retry receipts with workspace/Owner guards. No existing merchant row, credential or private master is deleted by migration. Verification uses disposable databases and leaves the working database unchanged.

The shortest isolated walkthrough is:

```powershell
npm run demo:activity-retention -- --smoke
```

The demo creates genuine fixture artwork, proof consent and a rejected supplier request, grants a named Operator history access, then previews two expired staging files. It places a documented hold on the first after preview, confirms deletion and verifies only the second file was removed, once. It then revokes the Operator and verifies that history and the same private master URL are denied while another valid workspace remains usable. It removes its own temporary data and sends no buyer message, supplier order or payment.

For a two-profile UI walkthrough on disposable data: the Owner opens **Activity and retention**, grants the Operator history access and opens an approval or supplier event. Open **Configure retention and preview deletion**, save an abandoned-upload period and choose **Preview retention**. Review the cutoff and two candidate IDs, place a hold on one, then explicitly confirm eligible deletion. Refresh to inspect the deleted/held results and hold reason. In the Operator profile keep an activity detail and private master link open; revoke the workspace member from Settings, then refresh/request both links. Switch to an independently authorised workspace to verify its access remains valid.

Verification: final-source `npm run lint`, `npm run typecheck` and `npm run build` passed. **128 automated checks passed**: 79 workspace-access/title-approval/private-artwork/proof/customer-case/supplier-submission regressions (including two genuine migration-preservation/schema-drift checks), 31 privacy/logging checks, eight unique governance acceptance checks, four audit-guard/BST checks and six retention-boundary checks. The main acceptance run also includes the logging check already counted in the logging group. The five-stage `demo:activity-retention -- --smoke` passed. Coverage includes failed/unknown writes, post-preview holds, partial-storage failure, concurrent retry, append-only audit, April/BST precision, encoded Activity detail keys, direct file-link revocation and an independently active second shared-workspace grant. The full repository-wide suite and live-provider verification were not run.

Final production-build browser verification passed **18 checks** with four screenshots at 1280px/360px. It covered keyboard filters and encoded detail links, refresh/URL persistence, actual Owner policy configuration, the exact UTC/Z cutoff, a two-file preview, a hold added afterwards, one deleted file, same-run confirmation replay with exactly one successful storage DELETE, read-only Operator delegation, direct event/file access and membership revocation. The same Operator retained a separately authorised second shared workspace and its private original. No horizontal overflow, browser errors or external requests were observed. Browser profiles, app/object servers and disposable databases were cleaned up. The working database was not migrated.

Focused governance checks after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/governance.integration.test.ts tests/governance-audit-guards.integration.test.ts tests/retention-boundaries.integration.test.ts tests/governance-logging.test.ts tests/auth-logging.test.ts
```

Changed-file map: `lib/governance/` contains current-authority checks, canonical history projection, safe audit appends, retention/retry services and HTTP/runtime adapters; `components/governance/` and the Activity pages/APIs provide the journey. Seller layout/header/navigation expose it. Private artwork/case download services add safe audit outcomes, the supplier worker adds a rejected-attempt event, and auth/Next logging suppress sensitive request data. Prisma schema/two migrations, focused fixtures/tests, `scripts/demo-activity-retention.mjs`, the npm command and this documentation complete PP-042.

## PP-043 - Restore, export and offboarding

PP-042 is complete on this branch at `d7ed8a0` (`Audit and privacy controls`), independently of this change. PP-043 reuses its append-only safe audit records, current-session authority, retention controls and protected file routes. No PP-042 prerequisite work is outstanding.

**Exports and handover** appears in the active workspace navigation for its Owner or an active Operator with a separate, expiring handover grant. The Owner grants that authority on the handover page; ordinary membership, history access and platform Admin status do not grant it. The personal entry is `/handovers`; the explicit context is `/workspaces/[workspaceId]/handovers`.

The review shows catalogue products/SKUs, exact completed master versions, open case summaries, outstanding tasks and external jobs. Select agreed artwork versions, cases and a named verified workspace recipient before confirming package creation. Download is a private, checksum-verified `.tar.gz`, containing:

- `manifest.json`, mapping internal record IDs and versions to archive paths, byte sizes and SHA-256 checksums;
- `catalogue.json`, retaining product/variant IDs and stable SKUs;
- `cases.json`, containing only selected open-case internal references and safe status summaries;
- `work.json`, containing outstanding workspace tasks and selected-case work references;
- the exact selected private artwork bytes under immutable version filenames.

Unselected versions, other workspaces, case attachments, buyer enquiry/reply text, addresses, personalisation and credentials are excluded explicitly. The manifest does not recursively checksum itself: the retained whole-archive SHA-256 covers it. Packages have a 128 MiB uncompressed-content and compressed-archive limit and are stored privately in PostgreSQL, rather than exposing public storage URLs. Artwork uses the existing private storage adapter and its 100 MiB per-master limit.

The raw recipient capability is shown only when a link is first issued; its hash is stored. Copy the link to the named recipient, who must sign in with their verified account and retain current workspace access. A capability alone grants no access. Links expire after 1 to 168 hours; issuing a replacement invalidates the previous link. Every page and actual archive request rechecks recipient membership, issuer authority, expiry and closure. Retry after a lost creation response retrieves the same package without recovering a raw token; explicitly issue a replacement link if needed. Handover routes, capabilities and queries are excluded from request logs. If the original package creator's authority expires, is revoked or replaced, delivery stops; the Owner must review and generate a fresh package. Link renewal rejects that case explicitly.

Safe audit history records handover authority grants/revocations, package creation/failure, replacement links, downloads, closure requests, credential revocation/failure and the single completed closure. Backup creation and passed/failed rehearsals use the same actor/workspace/subject/version/time/outcome pattern. No archive payload, raw capability or credential enters the audit.

Exporting keeps access open. Open a saved package and choose **Review closure** separately. The preview names outstanding work, current owners, in-flight requests, connections, delegated grants, memberships and private links. Give every outstanding item a disposition and the merchant Owner who retains responsibility. This records the agreed follow-up; it does not complete tasks or approve a case. Explicit confirmation starts one durable closure per workspace, immediately expires its handover links and fences provider operations. Its checkpoints:

1. discard this workspace's encrypted Etsy and PrintShrimp credentials, invalidate pending consent and increment connection generations;
2. revoke workspace-specific delegated access, pending invitations, proof links/reminders and non-owner memberships;
3. record one completed closure, preserving the merchant's records and private originals.

A failed step remains visible beside completed steps. Refreshing restores the original confirmed dispositions; retry runs only outstanding steps against that same closure. The final access step is atomic, including when the initiating Operator revokes their own membership. The next protected request denies their former access. Owner access, personal workspaces and independently authorised access/connections in other workspaces remain intact. Database guards prevent a late token-refresh response from restoring credentials. Queued jobs and provider calls recheck the durable fence even while closure needs attention.

Credential revocation here means discarding DoodleFleet's local credential copies and stopping their use. It does not revoke an entire provider account or issue a remote stop/refund. A request already sent cannot be undone by closure: the preview requires an Owner disposition for its reconciliation. This slice does not reopen a closed service connection.

### Restore a saved backup safely

Restore is a trusted database-operator command, never a browser request accepting database URLs or filesystem paths. It requires a named verified workspace Owner and access to the source PostgreSQL/private storage. The backup is a **complete private relational database snapshot** plus the selected workspace's completed master files. It is not the recipient package and must never be shared with a recipient: it includes other database rows, auth data and encrypted credentials. Backup files use private directory/file permissions; restrict their Windows ACLs to the operator as well. Metadata is bounded at 512 MiB; individual master files retain the PP-013 limit. Other private file classes, such as renders and case photos, are outside this rehearsal's file manifest.

The saved manifest contains per-table row counts/digests, foreign-key relationships and artwork version/file checksums. Its SHA-256 is anchored in source audit history. Restore accepts only a distinct local PostgreSQL database with matching migrations and no business rows, plus a separate empty private file directory. The local role must be able to set `session_replication_role` while importing the snapshot. The operation never resets a database or deletes an existing directory. It compares real restored rows, relationship definitions/edges, version counts and retained file bytes. Missing or corrupted files produce a failed rehearsal naming the exact version.

Use a dedicated local target instance. Provision and migrate that empty target using the same code revision before running restore; do not run the web app or any worker against it. `RESTORE_TARGET_DATABASE_URL` supplies its URL through the environment, never the command arguments. The source `DATABASE_URL` and existing PP-013 R2 settings come from the operator environment or `.env.local`/`.env`, with explicit environment values taking precedence. Example operator commands, after target provisioning:

```powershell
npm run restore:workspace -- backup --workspace WORKSPACE_ID --actor OWNER_ID --directory D:\private-backups\pp043-rehearsal
npm run restore:workspace -- restore --workspace WORKSPACE_ID --actor OWNER_ID --directory D:\private-backups\pp043-rehearsal --target-storage D:\private-restores\pp043-assets
npm run restore:workspace -- verify --workspace WORKSPACE_ID --actor OWNER_ID --directory D:\private-backups\pp043-rehearsal --target-storage D:\private-restores\pp043-assets
npm run restore:workspace -- history --workspace WORKSPACE_ID --actor OWNER_ID
```

The restore installs a target-only isolation marker before committing imported rows. Current workspace access, private files and provider sessions refuse that target so copied jobs/credentials cannot use source storage or providers through these paths. The command never starts business traffic. Each rehearsal retains actor, workspace, backup, time, counts and exact mismatches in the source's immutable history; the workspace page exposes scoped asset evidence and schema coverage, while global row totals remain in trusted operator output.

### Migration and local verification

Apply the two named additive migrations without an interactive migration-name prompt:

```powershell
npm run db:migrate:deploy
npm run db:generate
```

`20261204070000_workspace_handover` adds explicit handover grants, private packages, durable closure/checkpoints and credential-restoration guards. `20261204080000_restore_rehearsal` adds immutable rehearsal history and the isolated-target marker. Neither migration closes a workspace, removes a business row or revokes a credential. The working database was not migrated during verification.

The shortest reproducible walkthrough needs no live R2, Etsy or supplier credentials:

```powershell
npm run demo:restore -- --smoke
npm run demo:handover -- --smoke
```

The first creates two disposable databases, saves and actually restores two T-Rex master versions, checks 208 tables and 364 relationships, then corrupts one restored file and identifies its exact version while the saved backup/source bytes remain intact. The second creates a catalogue, an original/replacement master and damaged-print case; a named Operator packages only the agreed original for the Owner. It verifies the manifest, expires the recipient link on explicit closure, injects a credential-revocation failure, proves an already-queued supplier intent cannot send, then retries the same closure. An independent connection and the Operator's personal workspace still work. Both demos clean up their isolated data and disable live provider requests.

For two browser profiles on disposable data: in the Owner profile, open **Exports and handover**, grant a current Operator handover authority and leave an independent second workspace open. In the Operator profile select the catalogue's agreed original version, the open damaged-print case and the Owner recipient, then generate and copy the recipient link. Open it as Owner and download the archive; compare each manifest checksum. Return as Operator, open the saved package's closure preview, record the Owner dispositions and explicitly confirm. Refresh to inspect checkpoints; retry any failed step. The earlier recipient URL and revoked workspace access now fail, while the independent workspace remains usable. Restore rehearsal evidence appears after the operator CLI runs for that workspace.

Focused automated checks, after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/handover-archive.test.ts tests/handover-guards.integration.test.ts tests/handover.integration.test.ts tests/restore.integration.test.ts
```

Verification passed: `npm run lint`, `npm run typecheck` and `npm run build`; **163 unique automated checks** (135 existing access/provider/governance/auth-return regressions, 23 new handover/restore checks, two genuine migration-preservation/schema-drift checks and three logging checks). Both disposable demos passed. A production-build browser run passed **17 checks**, including keyboard entry, 360px layout, recipient archive checksums, injected revocation failure, full-refresh disposition preservation, explicit retry, self-revocation and independent workspace access. Seven screenshots had no horizontal overflow; no browser errors or external requests occurred. All owned fixture databases, private HTTP servers, Next processes and browser profiles were cleaned. The whole repository-wide test suite and live-provider revocation were not run; remote revocation is outside the implemented local credential-discard flow.

Changed-file map: `lib/handover/`, `components/handover/`, the personal/workspace handover pages, recipient page and APIs provide export/closure; `lib/restore/`, its operator command and migration provide real backup/restore verification. Seller layout/header/navigation expose the entry. Etsy/supplier connection, order/file-session services and workspace access add closure/restore fences. Prisma schema/two migrations, auth return/logging configuration, focused fixtures/tests, both demos, npm commands and this documentation complete the change.

## PP-044 - Operational alerts and notifications

**Work > Jobs and alerts** now includes operational occurrences before the existing render queue. It shows only records the current person can read, with the affected job/shop/order/line references, responsible person, last recorded source update/check and next safe action. Filters for Open/Resolved/All and alert type are kept in the URL. Existing render pagination remains independent. Named Reviewers can open eligible approval alerts without gaining access to artwork, shops or buyer/order records.

Connected source workflows:

| Alert type | Authoritative records and recovery destination |
| --- | --- |
| Failed render | PP-014 artwork/print/scene outputs; exact failed job. Private proof renders link to the current proof line for its Owner only. |
| Failed sync | Etsy sync, publication and receipt jobs. An uncertain write offers **Check Etsy outcome**; the existing source worker reads the remote outcome before considering another write. |
| Connection needing access | Etsy and PrintShrimp lost/revoked credentials, expired consent or an abandoned check lease. Transient failures do not invent lost authorisation. Links open the current connection screen. |
| Overdue approval | Pending PP-005 requests after their UTC due date; named eligible non-private reviewers see their authorised requests. Private commercial approvals remain Owner-only in this alert index and use their existing specialised workflow. A due date of today is not overdue. |
| Fulfilment hold | PP-032 line holds, supplier-submission/payment holds and Etsy dispatch holds; exact order line/release/tracking screen. |

Alerts are an index of source facts, not another authority grant. Every list, direct detail, protected follow-link and queued notification resolves current membership and source-specific permissions again. Owner-only order data stays Owner-only; shop-release grants are checked for supplier/dispatch records. A known alert ID or notification link cannot bypass those checks. Reading an alert never clears a hold, retries work, approves anything or calls a marketplace/supplier API.

One partial unique database key permits one open occurrence per workspace and source epoch. Polls, replayed events and worker restarts update that occurrence. A queued/running recovery attempt keeps it open until the source confirms recovery. Recovery resolves it; a later genuine failure gets a fresh occurrence. Connection successful-check epochs and resolved-hold event sequences distinguish a recovery that happened between worker polls. Resolved metadata stays immutable and retains its earlier owner/check time while its current destination is re-authorised. Deleted source records cannot be opened through retained history.

### Notification preferences and delivery

Open **Settings > Notification preferences** in the active workspace. A verified current member can edit only their own choices, independently in each workspace. Email is opt-in by alert type and defaults off. In-app occurrences remain visible regardless of email preferences. The supported transactional delivery channel is **email through the existing Resend configuration**; no SMS, push or buyer messaging was added. No preference grants record access.

A durable notification intent is unique per occurrence, recipient and channel. Before sending, the worker checks the latest preference, verified account, current workspace/record access, current source epoch and unresolved issue. Revocation, opt-out or recovery suppresses queued delivery. Concurrent workers cannot create duplicate deliveries. Preference request identities also prevent a replay from restoring an older selection after a newer change.

The intent is committed before the network call and uses a stable Resend idempotency key. One delivery attempt is retained as Sent, Failed, Unknown or Suppressed. A known provider rejection is Failed; a lost response, ambiguous provider response, rate limit or abandoned sending lease is Unknown. Neither is silently resent. The alert detail shows delivery separately from the original issue; there is no delivery retry button or automatic blind resend. Operators can inspect the source in-app while checking an uncertain email outcome separately. No automatic buyer reply or source retry is triggered.

Email subject/body contain only a fixed issue category and protected internal alert link. Buyer names, addresses, personalisation, free-form record titles, provider errors, credentials and signed file URLs are excluded. Recipient email is passed only to the delivery adapter. Application logs use fixed diagnostics; SDK debug output is disabled on the adapter instance even if RESEND_DEBUG was set. Audit records retain safe preference versions and delivery actor/reference/time/outcome. The current-access checks cover both the alert page and the actual follow endpoint, then the destination workflow checks again.

### Run and verify locally

Apply the named additive migration and generate the client:

```powershell
npm run db:migrate:deploy
npm run db:generate
```

`20261204090000_operational_alerts` adds occurrence, preference and delivery tables, scoped uniqueness/immutable terminal guards, and a nullable workspace scan timestamp/index for fair background polling. Existing business records are preserved; the migration enables no email preference and creates no alert, provider write or delivery. It does not alter a failed job or hold. Older migration-preservation tests now compare every column present before migration, consistent with the newer tests, and verify the new scan timestamp starts null.

The web app and a dedicated worker can run in separate terminals:

```powershell
npm run dev
npm run alerts:worker
```

For one bounded worker cycle use `npm run alerts:worker -- --once`. It needs `DATABASE_URL` and `BETTER_AUTH_URL`; real email also needs existing `RESEND_API_KEY` and `RESEND_FROM_EMAIL`. Optional `ALERT_WORKER_INTERVAL_MS` defaults to 5000 and accepts 1000-60000. Deploy it as a separate Railway service using the same environment and migrations. Existing `render:worker` and `orders:worker` also reconcile/deliver alerts after their normal cycles, so those deployments can use the addition without starting another service. Multiple workers share the same database deduplication. The alert worker itself needs no R2 credentials and never retries source writes.

The shortest complete isolated walkthrough uses captured local delivery and no live provider credentials:

```powershell
npm run demo:operational-alerts -- --smoke
```

It creates real disposable render, sync and order-line source records. A failed render is replayed three times across fresh worker instances: one open alert and one captured opted-in email. A queued retry keeps that occurrence until actual render success; a later opted-out failure remains visible without email. A lost Etsy response offers Check Etsy outcome and resolves by readback while an unrelated hold stays open. A failed email remains a separate outcome. Finally, revoking the Operator after queuing suppresses sending and denies the old protected alert link, while their personal workspace still works. The demo removes its database and disables live external requests.

For the UI journey with disposable source data: opt the Operator into Failed renders under Settings, cause a fixture render failure and run one alert cycle. Open Jobs and alerts, filter Failed renders, inspect the exact occurrence and follow its recovery action. Return after the render actually succeeds and select Resolved. Opt out, create a later failed render, and verify it is still in-app. As Owner inspect a fixture uncertain-sync alert and a separate line hold; resolving the sync must leave the hold open. An alert detail lists separate delivery outcomes, including any captured failure.

Focused checks after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/operational-alerts.integration.test.ts tests/operational-alert-guards.integration.test.ts tests/operational-alert-sources.test.ts tests/operational-alert-email.test.ts
```

Verification passed: `npm run lint`, `npm run typecheck` and `npm run build`; **113 unique automated checks** across 72 earlier workflow/privacy checks, 30 focused operational-alert checks, 10 additional genuine migration-preservation/schema-drift checks and the new request-logging check. The first render migration comparison exposed only the expected new nullable scan column; its test now verifies all frozen legacy columns and passes with the other nine migration checks. No existing business value was changed by migration. The five-stage disposable demo passed.

Final production browser verification passed **16 checks** with six screenshots at desktop/360px: URL filtering/refresh, keyboard opt-in/out, one locally captured send, failed email separate from the source, exact uncertain-sync recovery link, independent holds, fresh later failure, queued-send revocation, denial of old alert links, personal workspace preservation and foreign-workspace denial. There was no horizontal overflow, browser error or external request. All owned databases, object adapters, web servers, Chrome processes and profiles were cleaned up. The working database was not migrated. The full repository-wide suite and live Resend inbox/bounce delivery were not run; fixture delivery and provider-response simulations were used.

Changed-file map: `lib/operational-alerts/` provides safe source projections, current authority, occurrence reconciliation, preferences, durable notification delivery and HTTP/runtime adapters. New alert/preference pages/APIs and `components/operational-alerts/` extend Jobs and alerts. Seller navigation, workspace switching and Settings expose the flow; the sync recovery button names uncertain outcomes explicitly. Prisma schema/migration, worker scripts, npm/environment settings, fixtures/tests and this documentation complete PP-044.

## PP-063 - Accessible journeys and service measurements

The seller journeys use the existing sign-in, listing library/editor, All orders, variant mapping and Jobs and alerts routes. No test-only page or additional seller workflow was introduced.

Accessibility changes:

- A blank title-only listing now gives a persistent, field-associated error, marks the title invalid and returns focus to that field. Choosing a product still permits its title as the default. Server validation remains authoritative.
- Draft creation now opens a fresh authenticated server document after saving. The keyboard regression reproduced a stalled client transition despite a successfully saved record; the targeted navigation avoids that stale loading screen without requiring a manual reload.
- Draft creation/editor saves and sign-in expose live progress. Shared supplier feedback keeps its alert/status regions mounted and announces changes; field errors can point to their own description ID.
- Each order-hold action names the affected SKU and issue, with separate links and 44px minimum targets. Hold anchors are focusable and status is expressed in text, including Open, Resolved, On hold and Ready. Resolved holds label their retained message and guidance as Original issue and Original next action.
- Render states use Waiting (queued), In progress, Completed and Failed text in Jobs and alerts and job detail. They are rebuilt from persisted source records after refresh.

### Repeat the keyboard journeys

After installing dependencies and applying the migration below, use a production build and Chrome:

```powershell
npm run build
npm run verify:journeys -- --smoke
```

`CHROME_PATH` can select an installed Chrome executable; the default is the existing Windows Chrome installation. The command creates and removes its own PostgreSQL databases, local private storage and isolated browser profiles. It blocks live provider traffic and never reads a business database. Do not regenerate Prisma or rebuild while the verification process is running on Windows.

At both 360 and 1280 CSS pixels it signs in through the ordinary form using keyboard events, navigates with Tab/Enter/Space, submits an invalid draft, corrects it, saves it and reopens the same record. It checks accessible control names and required/invalid metadata through Chrome's accessibility tree, field/error associations, focus-visible styles and viewport bounds. Explicit Tab-order assertions cover email-to-password and source-product-to-title; focus traces record the rest of the route. The mobile menu is opened and closed by keyboard, with Escape returning focus to its trigger. All seller interactions use keyboard input, not injected DOM clicks or focus.

The order journey starts from seller navigation and All orders, finds the held SKU, follows its specific action and saves a compatible supplier mapping on the normal variant page. Returning and refreshing records the mapping hold as Resolved while preserving the same unrelated wording hold and the ready sibling. The nursery line correctly remains On hold because its wording still needs attention. Both viewport runs also refresh Jobs and alerts and assert all four genuine persisted job states.

The report contains screenshots, safe focus traces, accessibility metadata and an allowlisted live-region mutation timeline. This verifies browser semantics and text changes, not actual speech. NVDA/JAWS or VoiceOver announcements and reading order, high-contrast/forced colours, text zoom, touchscreen keyboards and magnification still require manual assistive-technology checks. The evidence covers these journeys rather than a site-wide WCAG certification.

Recorded production-browser outcomes:

| Journey | 360 CSS pixels | 1280 CSS pixels |
| --- | --- | --- |
| Keyboard sign-in, validation correction, actual draft save and reopen of the same ID | Passed | Passed |
| Find SKU hold, correct supplier mapping, refresh, retain unrelated hold and ready sibling | Passed | Passed |
| Waiting/in-progress/completed/failed Jobs states survive an actual document refresh | Passed | Passed |

The final run passed **23 browser checks**, including **57 visible-focus/in-viewport checks**, eight accessibility-tree snapshots, 14 allowlisted live-region observations and ten screenshots. Mobile Escape restored the menu trigger; the desktop uses static navigation rather than that dialog. Field-associated error focus, actual editor saves, separated 44px hold actions and historical resolved labels were verified. Browser errors and external requests were both zero. The runner fails if successful creation needs a diagnostic manual reload; the corrected journey needed none. All owned fixture databases, servers, storage adapters and Chrome profiles were cleaned.

### Listing library benchmark

Run the benchmark against the production build, separately from browser tests and render fixtures:

```powershell
npm run benchmark:listings -- --label local --samples 30 --warmups 5
```

It creates 1,000 representative drafts in one disposable workspace: 250 title-only, 250 product-linked, 250 with destination/copy, and 250 with offered variants and approved prices. The linked stages span physical/digital products, and the destination stages cover two shops, across 20 products, 40 SKUs and 40 approved price revisions. All drafts still await destination media. It signs in through the normal HTTP auth endpoint and measures the first normal `/workspaces/[workspaceId]/listings` page, including the completed authenticated HTML stream. Static-shell time to first byte is reported separately so it cannot conceal delayed authenticated content. A separate direct service segment includes current-authority reads and completeness assessment.

The command uses 5 excluded warm-ups followed by 30 sequential full-document requests. There is no browser/router cache; requests specify no-cache/no-store. The production static shell can be reused, Node modules/connections/PostgreSQL buffers are warm, OS caches are not flushed and the shared host is not reserved. Each response must contain the authenticated library and its 1,000-record total. The report includes sample counts, errors, response sizes, build ID, UTC window, hardware/software and nearest-rank p95. No listing title/copy, buyer payload, file bytes or credential is serialized as measurement data.

Provider latency is a separate measurement through the installed Etsy client against a local HTTP fixture, with two sequential identity/shop reads and an explicit 25 ms delay per endpoint. Its error count and observation window are separate. It is not live Etsy latency, and nothing is subtracted from the listing result: that page makes no external request. Pilot/Railway networking, real provider latency, cold starts, concurrent users and browser image/LCP timing remain open deployment measurements.

The final production-build **local baseline** on 2026-12-03 was:

| Measurement | Result |
| --- | --- |
| Complete authenticated first-page HTML, 30 samples | p50 162.62 ms; **p95 235.93 ms**; maximum 276.68 ms |
| Static-shell time to first byte, same samples | p95 7.57 ms; not used to assess the authenticated-page target |
| HTTP/content errors | **0/30** |
| Proposed p95 target below 2,000 ms, excluding external requests | **Passed locally**; external requests on the listing path: 0 |
| Separately sampled library service/assessment, 10 samples | p95 106.45 ms |
| Separate Etsy HTTP fixture, 30 samples | p95 62.42 ms; errors 0/30; deliberately delayed fixture, not live Etsy |

Environment: Node 24.10.0, Next 16.4.6, PostgreSQL 18.6, Windows 10.0.19045, Xeon W-2135 at 3.70 GHz, 12 logical CPUs and 63.68 GiB RAM. The page sample window was `2026-12-03T20:33:16.267Z` to `20:33:21.526Z`; provider samples were separate at `20:33:22.225Z` to `20:33:24.066Z`. These are warmed, single-user loopback observations on a shared developer machine. The target was not missed, so no speculative performance fix was made. Pilot-environment verification remains open.

### Operational measurements in Jobs and alerts

Owners and Operators can inspect service measurements on Jobs and alerts, with a selected UTC observation window. The protected endpoint is `/api/workspaces/[workspaceId]/service-measurements?hours=24`. Operator aggregates cover ordinary private renders only; merchant sync aggregates are Owner-only. Reviewers receive no aggregate grant. Access and source permissions are checked on every request, including after membership revocation.

The additive `20261204100000_service_measurements` migration adds only render-attempt metadata and reverse Prisma relations. No existing scalar value is changed. Apply it without an interactive migration-name prompt:

```powershell
npm run db:migrate:deploy
npm run db:generate
```

The worker records workspace/render/lease IDs and queued, eligible, started and terminal UTC timestamps at actual execution boundaries. It records a completed attempt only after the existing verified output-storage readback. Manual/automatic retries retain separate measurements, and an expired lease becomes Abandoned rather than a fabricated successful duration. Terminal evidence is immutable and duplicate finalization cannot count an attempt twice. Earlier or invalid-clock attempts remain unmeasured. Private buyer-proof processing is excluded.

The definitions shown alongside the measurements are:

| Measurement | Definition |
| --- | --- |
| Queue wait | Attempt start minus its actual queue event; includes scheduled retry backoff. |
| Eligible queue wait | Attempt start minus the later of queueing and scheduled eligibility; excludes backoff. |
| Render duration | Claim through verified output readback, including private storage; not CPU-only image time. |
| Render error rate | Failed / (completed + failed) attempts finished in the UTC window; retries are separate attempts and abandoned leases are reported separately. |
| Sync freshness | Latest confirmed field baseline, publication or receipt reconciliation; a connection health check does not count. This is workspace freshness rather than every shop's freshness. |
| Sync error rate | Failed/partial/needs-attention versus completed sync passes observed in the window, including retries. |
| Oldest unassigned failure | First server observation of an open failure without an active explicitly assigned follow-up task. Requester attribution is not assignment. |

Measurement timestamps display explicit UTC seconds and milliseconds, including during BST and the repeated autumn local hour. Current state counts are not restricted to the window. Queue percentiles use attempts started in it; terminal durations/error rates use attempts finished in it. Empty samples, unknown sync freshness and known zero are distinct. No PRD numeric target is configured for queue wait, render duration, sync freshness, unassigned-failure age or error rates; these are baselines.

Telemetry stores only IDs, timestamps and constrained outcomes, and exposes aggregates plus authorised internal references. It never copies buyer names, addresses, personalisation, filenames, settings, raw errors, credentials, private URLs or file contents. Existing protected workflow evidence stays separate from telemetry. Privacy tests seed such values and verify their absence from measurement records/responses and captured application logs.

To repeat an actual local worker baseline with ten small Sharp renders and one intentionally injected storage failure:

```powershell
npm run demo:service-measurements -- --smoke
```

The measured fixture uses 72 x 90 RGBA masters, the private in-memory adapter and concurrency 1. On this run, the 11 attempts had queue p95 **837 ms**, eligible-queue p95 **837 ms**, render p95 **84 ms**, and a **9.09%** error rate from the one injected failure. The first-observed unassigned-failure age was **126 ms**. Its UTC window was `2026-12-03T18:52:57.237Z` to `2026-12-03T19:52:57.237Z`. No sync had occurred, so sync freshness was explicitly unavailable. These tiny local fixtures establish measurement behavior, not print-size or production performance targets. A separate controlled-clock test verifies an exact known sync age and a 50% two-pass sync error rate.

Verification: `npm run lint`, `npm run typecheck` and the final production build passed. **88 automated checks passed**: 78 existing render/listing/readiness/proof/alert/privacy regressions and ten focused measurement checks, including the two UTC/BST precision cases. The real local render demo, final 30-request production benchmark and 23-check keyboard runner passed. The full repository suite, live provider and pilot-environment checks were not run. The working database was not migrated.

## PP-045 - Prove the pilot end to end

The Launch checklist now includes fixed **Rehearsal** and **Live pilot** runs with standard Kingfisher and personalised nursery journeys, source-linked timelines, exact released-file hashes, actual matched costs and recorded failure-scenario outcomes. The PP-030 expansion gate now also requires both confirmed live journeys; earlier fixture/manual checklist evidence alone cannot authorise live expansion. Earlier sign-off records remain history.

Run `npm run demo:pilot-rehearsal -- --smoke` for the isolated authenticated application-route rehearsal. It uses disposable PostgreSQL, private fixture storage and fixture providers, with no live orders, charges or buyer notifications. See [the PP-045 verification guide](docs/verification/pp045.md) for migration steps, source provenance, the walkthrough, check results and evidence still required for live sign-off.

The checked-in, sanitised acceptance record is [docs/verification/pp063-local-results.json](docs/verification/pp063-local-results.json). It records all four journey outcomes, measurement windows, cache/sample conditions, environment, source-safe metrics and open manual checks without file bytes, buyer payloads or credentials. Individual reruns print their temporary JSON/screenshot report locations.

Focused measurement regressions after client generation:

```powershell
node --conditions=react-server --import tsx --test --test-concurrency=1 tests/service-measurements.test.ts tests/service-measurements.integration.test.ts
```

Changed-file map: the auth/listing/order/shared-feedback components contain the accessibility fixes; render status presentation, Jobs page, `lib/service-measurements/`, its API, worker instrumentation, Prisma schema/migration provide durable measurements. The checked-in keyboard runner, benchmark, local timing demo, isolated fixture helpers/tests, npm commands and this documentation provide repeatable evidence. The measured listing target passed locally, so no speculative catalogue optimization was introduced.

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

For the PP-002 release, follow the explicit stop/drain → migrate → start maintenance order above. A pre-deploy command running while old replicas still accept writes does not satisfy this release's compatibility requirement. Railway and production release execution are separate operator steps.

The [pre-deploy step](https://docs.railway.com/deployments/pre-deploy-command) has private-network/database access and blocks deployment on migration failure. Build and app startup do not run migrations. For promotion, open an SSH shell inside the correct app service/environment (`railway ssh --service <APP_SERVICE_NAME>`) and run the same explicit first-admin command from the app root. No Railway database mutations are performed by local verification.

## Verification and changed-file map

Local verification starts Compose PostgreSQL, uses real Prisma migrations, and checks a newly created smoke row survives stop/restart without resetting the database. `npm test` creates its own disposable local PostgreSQL clusters, applies Prisma migrations through `migrate deploy`, and removes only those test clusters. It never uses Railway. Test email callbacks are captured in memory, never sent externally. Live Resend delivery and a complete Google consent/callback require real credentials.

- Docker/environment: `compose.yaml`, `.env.example`, `.gitignore`, `scripts/local-db.mjs`, `scripts/local-settings.mjs`, `scripts/setup-local-env.mjs`.
- Prisma: `prisma7.config.ts`, `prisma/schema.prisma`, `prisma/migrations/*`, `lib/prisma-client.ts`, `lib/db.ts`, `scripts/prisma-local.mjs`.
- Authentication: `lib/auth.ts`, `lib/auth/*`, `lib/auth-client.ts`, auth/admin API routes, public auth pages, `components/auth/*`, and `components/sign-out-button.tsx`.
- Access/UI: seller/admin layouts and pages, dashboard action, `lib/data/*`, seller API routes, and `lib/public-navigation.ts`.
- Tooling/tests: package and lock files, TypeScript/ESLint config, `scripts/promote-admin.mjs`, auth-schema generation helper, and `tests/*`.

The Prisma config's Effect dependency is overridden to patched 3.22.1, keeping Prisma 7 while resolving the dependency's published ReDoS advisory.

## PP-040 - Service invoices and allowances

**Work > Service invoices** lets the explicitly assigned engagement representative record delivered work, prepare or record an invoice, request the named merchant's approval of exact extras, issue an immutable invoice and record separate payments or credits. Merchants receive their read-only invoice and exact extra-charge decision view. PP-008 accepted agreement allowances and PP-038 money conventions are reused; invoice charges/credits and settlements have separate reporting categories and do not affect merchant order contribution or Etsy payouts.

Run `npm run demo:service-invoices -- --smoke` for the disposable GBP75 invoice journey (GBP60 package, two included revisions, one approved GBP15 extra, GBP10 credit, GBP40 payment and GBP25 outstanding). See [the PP-040 guide](docs/verification/pp040.md) for migration steps, coordinator assignment, changed files, verification and the two-profile walkthrough. The fixtures make no live charge, refund, supplier or marketplace request.

## PP-041 - Cross-client service desk

**Assigned client work** combines only currently authorised merchant tasks, approval requests and explicitly assigned proof previews. Source links retain their merchant context and return filters/page. Every write and private CSV download rechecks the original workspace and record grants; revocation cannot be bypassed through a stale form, proof URL or previously prepared combined export.

Run `npm run demo:assigned-client-work -- --smoke` for the isolated authenticated fixture, or build then run `npm run verify:assigned-client-work -- --smoke` for the production two-tab browser journey. See [the PP-041 guide](docs/verification/pp041.md) for migration steps, proof view grants, verification and the shortest revocation walkthrough.

## PP-046 - Preview and apply bulk listing changes

**Your listings > Bulk edit** prepares a saved selection of explicit listings, the current page or all matching results. Title, description and tag changes are previewed per shop; existing listing-specific copy is preserved by default. The owner approves the exact batch, and every item rechecks its revision and authority before applying. Local changes stay local. Etsy updates reuse signed-off revisions, launch gates and the existing sync worker's safe recovery.

Run `npm run demo:bulk-listings -- --smoke` for the isolated local/partial-failure journey. Build, then run `npm run verify:bulk-listings -- --smoke` for the production browser check. See [the PP-046 guide](docs/verification/pp046.md) for migration, recovery behavior, checks and the shortest walkthrough.

## PP-047 - SEO research and AI-assisted copy

Open **SEO review** from a listing editor to record keyword intent and sources, request proposed title/description/tags, compare and edit each field, then save only explicitly accepted local overrides. Catalogue facts and accepted brand-brief context ground the proposal; research cannot establish product claims. Channel blockers, known unsupported claims and advisory SEO feedback are separated. Provider failure, retry, discard and stale comparisons preserve saved draft copy.

Generation requires server-side `OPENAI_API_KEY` and an explicitly selected `SEO_AI_MODEL`. The isolated fixture uses no live provider credentials: run `npm run demo:seo-review -- --smoke`, or build then `npm run verify:seo-review -- --smoke`. See [the PP-047 guide](docs/verification/pp047.md) for provider configuration, migration, checks and the shortest walkthrough. No SEO action updates Etsy.

## PP-048 - Schedule approved listing updates

Open **Schedule update** from the sign-off screen for an approved, linked Etsy listing. Review its exact changes and named local time zone, then confirm. Publishing queue retains the schedule, original approval, actual attempt and confirmed outcome. Pending updates can be rescheduled or cancelled; worker checks and an atomic outbound fence protect against stale claims and access loss.

Run `npm run demo:scheduled-listings` for the disposable controlled-clock fixture, or build then run `npm run verify:scheduled-listings` for the production browser reschedule/cancel journey. See [the PP-048 guide](docs/verification/pp048.md) for migration, DST handling, recovery and local commands. Execution uses the existing `npm run render:worker` and Etsy read-back recovery.

## PP-049 - Digital downloads and digital order routing

Open **Digital file packs** from a digital listing to select approved PNG/JPEG print files, set buyer-facing names, preview exact files and release an immutable manifest. PP-026 uses the released manifest in listing sign-off. Paid digital lines retain the version effective at purchase; manual handoff evidence remains separate from buyer downloads and physical supplier tracking.

Run `npm run demo:digital-file-packs` for the isolated three-file pack, late-import and mixed-order journey. Build then run `npm run verify:digital-file-packs` for the production keyboard/browser check. See [the PP-049 guide](docs/verification/pp049.md) for sourced Etsy limits, migration, safe mixed-order routing, checks and local commands. Local release does not upload files to Etsy; mixed receipts hold automatic receipt-wide dispatch notifications for manual channel review.

## PP-050 - Template impact and catalogue lifecycle

Replace, archive, withdraw and retire actions now show the exact source version, affected drafts/live listings and retained historical files before confirmation. Replacement masters remain staged until explicitly adopted. Compatible replacements queue new outputs for review through `npm run render:worker`; current live media and approved order files keep their original references. Supplier withdrawal creates market-specific remapping work without rendering images. Retired products reject new drafts and production configurations while preserving their history.

Apply `20261204180000_catalogue_impact` with `npm run db:migrate:deploy`, then run `npm run db:generate`. Run `npm run demo:catalogue-impact` for the isolated shared-template regeneration fixture, or build then run `npm run verify:catalogue-impact` for the normal-route keyboard/browser journey. See [the PP-050 guide](docs/verification/pp050.md) for changed files, migration, 161 passing focused/relevant checks, final check status and the shortest walkthrough. Fixtures make no live marketplace or supplier changes.


## PP-056 - Monthly reviews and merchant reporting

Open **Performance review** to select the authorised merchant, shop and month. Reports reconcile to PP-039 using transaction dates, Europe/London and an explicit source cut-off. Costed-sales margins compare actual charges with the price estimate approved at purchase; uncosted sales stay separate. Record range, retention and renewal commentary with named actions, then share an immutable dated version. A later charge can produce a revised report without rewriting the original.

Apply `20261204190000_monthly_performance_reviews` with `npm run db:migrate:deploy`, then run `npm run db:generate`. Run `npm run demo:performance-review` for the isolated GBP24/60% estimate to GBP22/55% actual journey, or build then run `npm run verify:performance-review` for the production browser check. See [the PP-056 guide](docs/verification/pp056.md) for access grants, calculations, changed files, migration, test results and the shortest walkthrough. No new provider credentials or worker are required.


## PP-061 - Reviewable portfolio and public service evidence

Open **Portfolio examples** in the merchant workspace to prepare an exact private artwork/scene display, record public-use rights and merchant consent, and approve the image and copy before publishing. Revisions stay private until reviewed. Public service/channel wording follows the specific retained pilot evidence; fixture rehearsals never establish live availability. Withdrawal removes the public example and denies copied display URLs while preserving private history.

Apply `20261204200000_reviewable_portfolio` with `npm run db:migrate:deploy`, then `npm run db:generate`. Run `npm run demo:portfolio` for the isolated preview-to-withdrawal journey, or build and run `npm run verify:portfolio` for production-browser verification. The positive LIVE-evidence test restores a trusted saved-LIVE fixture into an isolated database; it is not real live verification. See [the PP-061 guide](docs/verification/pp061.md) for rights/access rules, private bucket and cache controls, all changed files, checks and the walkthrough.


## PP-062 - Version the merchant brand guide

Open **Brand and range > Open brand guide** to prepare dated revisions with exact private file versions, a palette, voice guidance, writing sample and permitted uses. The owner clears specific file uses, then publishes or authorises a named Reviewer for the exact revision. Authoring screens show the current guide and let permitted users explicitly adopt it. Earlier approvals retain their recorded guide; selected older drafts receive deduplicated review tasks without content changes.

Apply `20261204210000_versioned_brand_guides` with `npm run db:migrate:deploy`, then run `npm run db:generate`. Run `npm run demo:brand-guides` for the isolated logo/guide/listing history and selected-draft journey, or build then run `npm run verify:brand-guides` for the production keyboard/browser check. See [the PP-062 guide](docs/verification/pp062.md) for changed files, permissions, migration, results and the shortest walkthrough. No new provider credentials or worker are required.


## PP-051 - Plan a marketing calendar and creative

Open **Content calendar** to choose campaign products and plan organic Pins/social posts, shopping-feed items or paid advert creative. Each entry has its own account owner, responsible person, named-zone publication time, approved-media crop, copy and alt text. PP-005 reviews the exact saved version. Mark ready rechecks its confirmed live listing destination, source and dated offer; planning makes no external publishing or advertising calls.

Apply `20261204220000_marketing_content_calendar` with `npm run db:migrate:deploy`, then run `npm run db:generate`. Use `npm run demo:content-calendar` for the isolated Kingfisher Pin/Instagram journey, or build then run `npm run verify:content-calendar` for the production browser check. See [the PP-051 guide](docs/verification/pp051.md) for changed files, private storage, permissions, migration, checks and the shortest walkthrough. No new provider credentials or worker are required.

## PP-052 - Publish social posts and handle responses

Open **Posting and responses** from an approved organic Content calendar entry. An owner or account-authorised Operator can download the exact approved manual posting pack, then record the public post URL and actual posting time separately from its Etsy destination. Post-specific comments become assigned response tasks; click observations retain their source and distinguish zero from an unavailable figure. Owners manage expiring channel/account grants from that screen.

Apply `20261204230000_social_publication_responses` with `npm run db:migrate:deploy`, then run `npm run db:generate`. Run `npm run demo:social-posts` for isolated manual-pack, lost-response recovery and response-task fixtures, or build then run `npm run verify:social-posts` for the production browser journey. Manual Pinterest, Instagram and Facebook static-image packs are supported. The durable integration path uses `npm run render:worker`, but its production provider registry is empty: no live social adapter or credentials are enabled. See [the PP-052 guide](docs/verification/pp052.md) for authority, retries, migration, checks and the walkthrough.

## PP-053 - Eligibility and health of product feeds

Open **Product feeds** and choose the shop's Google Merchant Center destination. Record account, domain and direct-checkout evidence, then preview exact approved listing variants with checked public product and display-image URLs. Unavailable items are suppressed. The complete replacement TSV identifies removals from the same owning data source; downloading leaves delivery unconfirmed. File receipts, item disapprovals and broken-URL observations retain their own evidence and times, and a failed attempt preserves the last successful delivery.

Apply `20261205000000_product_feeds` with `npm run db:migrate:deploy`, then run `npm run db:generate`. Use `npm run demo:product-feeds` for the disposable three-product and health journey, or build then run `npm run verify:product-feeds` for the production browser check. Production supports an owner-managed manual TSV upload and external result recording. The existing `npm run render:worker` also supports injected fixture delivery and health adapters; no live Merchant API adapter is enabled. See [the PP-053 guide](docs/verification/pp053.md) for rules and official sources, permissions, migration, verified capabilities, checks and limits.


## PP-054 - Consent-based email and retention

Open **Email audience** to create a merchant opt-in page, inspect purpose-specific consent and draft a collection announcement or feedback request. Email ownership is confirmed before enrolment. PP-005 approves the exact saved message, sender and audience permission; the worker rechecks current consent, suppression and sending authority before each provider handoff. Unsubscribe needs no account and leaves transactional proof messages unchanged. Orders never enrol a buyer.

Apply `20261205010000_marketing_email` with `npm run db:migrate:deploy`, then run `npm run db:generate`. Configure separate stable `MARKETING_EMAIL_ENCRYPTION_KEY` and `MARKETING_EMAIL_SUPPRESSION_KEY` values alongside the existing Resend sender/key and auth origin. Start the app with `npm run dev` and the separate worker with `npm run render:worker`. Run `npm run demo:marketing-email` for the isolated opt-in, withdrawal-before-send, deduplicated delivery and retention fixture, or build then run `npm run verify:marketing-email` for the production browser journey with local email capture. See [the PP-054 guide](docs/verification/pp054.md) for keys, sending grants, retention controls, migration, changed files and verification limits.


### PP-055 paid campaigns

Open **Paid campaigns** in the seller menu or follow the link from Content calendar. Prepare approved paid-advert creative first, then draft the exact test, attribution window, measurable criteria and spend cap. Merchant approval uses PP-005. A proposed cap increase leaves the existing approved cap effective until the new revision is authorised. The PP-008 standing advertising limit stays separate; an owner must explain an exact campaign exception.

External launch, cumulative spend, attribution and pause records are manual evidence. These controls do not buy advertising or change an external campaign. Owner-issued campaign grants allow named active Operators to record evidence and see that campaign's financial report without granting general buyer/order access. Reports reuse actual PP-038 contributions; missing costs remain incomplete. Overspend and performance thresholds create assigned My work tasks. Use **Recheck thresholds and assigned work** for elapsed-time reviews.

Migration: `20261205020000_paid_campaigns`. Apply with `npm run db:migrate:deploy`, then `npm run db:generate`. No new provider credentials or worker command are required.

Fixture verification: `npm run demo:paid-campaigns`; production browser verification after a build: `npm run verify:paid-campaigns`. Both create and remove isolated local data and use fixture providers. See [the PP-055 report](docs/verification/pp055.md) for check results and the budget-to-overspend walkthrough.


### PP-057 service workload, cover and playbooks

Open **Assigned client work -> Workload, cover and playbooks**. Operators log their own dated effort against permitted merchant work. The assigned service lead records internal rates and views labour cost against issued service invoices or an explicitly allocated accepted agreement fee. Missing rates stay incomplete. Work revision counts and time-entry edits remain separate, and effort never generates invoice charges or retail postings.

Owners authorise the named service lead for exact tasks and procedure versions through **Settings -> People and permissions -> Service cover authorisations**. Timed cover uses scoped grants, expires on every protected request and preserves other memberships. Handovers link directly to selected work and pinned procedures. Dated quality findings create one assigned follow-up.

Migration: `20261205030000_service_workload`. Apply with `npm run db:migrate:deploy`, then `npm run db:generate`. Rehearsal: `npm run demo:service-workload`; production browser check after a build: `npm run verify:service-workload`. No live provider credentials or new worker are required. See [PP-057 verification](docs/verification/pp057.md) for evidence, permissions, changed files and the local walkthrough.


## PP-058 - eBay channel pilot

Open **eBay pilot**, or the selected shop's **Connections -> eBay pilot checklist**, to approve an exact SKU range and inspect listing, order, cancellation, dispatch and actual-cost evidence. The owner separately authorises each bounded test. Fixture, sandbox and live evidence stay distinct; broader rollout requires confirmed live journeys and reconciled costs for that shop. Every other shop stays disabled.

Apply `20261205040000_ebay_pilot` with `npm run db:migrate:deploy`, then `npm run db:generate`. Run `npm run demo:ebay-pilot` for the isolated Kingfisher rehearsal with no live calls or charges. Run the separate `npm run ebay-pilot:worker` for durable attempts; production's eBay provider registry is empty and no live/sandbox adapter is enabled. See [the PP-058 guide](docs/verification/pp058.md) for official capability sources, permissions, conflicts, migration, checks, limitations and the walkthrough.


## PP-059 - Shopify and owned storefront pilot

Open **Owned storefront**, or follow **Shop setup and buyer experience -> Owned storefront and checkout pilot**, to agree one shop's range, ownership, operating links and consent/analytics checks. Trace the normal buyer checkout into exact native order, confirmation and tracking evidence, then record merchant handover. Fixture, Shopify development, test and confirmed live evidence stay separate.

Apply `20261205050000_owned_storefront_pilot` using `npm run db:migrate:deploy`, then `npm run db:generate`. Use `npm run demo:storefront-pilot` for the disposable A3 x2 / GBP113 buyer journey, or build and run `npm run verify:storefront-pilot` for the browser walkthrough. A real read-only Shopify connection needs `SHOPIFY_TOKEN_ENCRYPTION_KEY` (base64 32-byte key), a permitted installed app/token and the merchant owner's explicit setup. The verifier uses Admin GraphQL2026-10 queries only; purchases, domain/ownership changes and payment activation are performed externally under separate merchant authority. See [the PP-059 guide](docs/verification/pp059.md) for official sources, migration, permissions, checks and launch evidence still required.


## PP-060 - Additional suppliers and sales channels

Open **Suppliers and samples -> Assess additional suppliers and sales channels; plan a fallback**. Record candidate evidence, exact sample sign-off, merchant-accepted terms, a scoped fallback plan and a disruption. Review the original and substitute costs before explicitly routing one order line. The primary mapping, sibling lines and original submission history stay intact; an uncertain original send must be reconciled first. Sales-channel assessments never enable a supplier route.

Apply `20261205060000_supplier_fallback` with `npm run db:migrate:deploy`, then `npm run db:generate`. Run `npm run demo:supplier-fallback` for isolated fixture verification or build and run `npm run verify:supplier-fallback` for the browser walkthrough. This feature records a manual fallback decision; it does not connect to Gelato, place a substitute order, pay a supplier or mark dispatch. See [the PP-060 guide](docs/verification/pp060.md) for authority, capability sources, migration, checks and the disruption-to-fallback walkthrough.


## Shop-first seller catalogue and Etsy sale controls

Default seller sign-in now opens `/seller-home`. A verified Owner without a connected shop sees **Do you already have a shop?**, with **Connect my Etsy shop** and **Set up a new shop**. Connecting creates an explicitly marked pending local record only when needed, reuses it on repeated attempts, and takes the actual shop identity/name from Etsy after confirmation. Existing local shops can be selected by their exact IDs. Local setup prepares DoodleFleet records; opening a new Etsy storefront is a separate Etsy step. Local title-only drafts remain available.

A user-bound, HttpOnly shop preference remembers an explicitly selected accessible shop for a year in that browser. Every read and selection validates current ownership/workspace access against PostgreSQL; the cookie grants no authority. One connected shop opens automatically, several without a valid preference show a chooser, and explicit workspace/invitation/handover links retain their destination. Admin and delegated work routes keep their existing access rules. The signed-in header exposes the active workspace's shop switcher.

The canonical shop screen is `/workspaces/{workspaceId}/shops/{shopId}/listings`. Confirming a listing-read connection queues one durable catalogue refresh; its page starts the read-only job and displays retained progress, last successful refresh, retry, search and Etsy-state filters. It reuses the existing paginated importer and immutable preview items. Unmatched/no-SKU listings can be browsed before products, artwork or supplier mappings exist. Reopening and reconnecting reuse the retained external identities; refresh does not create local drafts. Explicit matching and the existing local edit/review/publish routes remain separate. Etsy sale status and local draft status are displayed independently.

Existing-listing controls change only `state=active` or `state=inactive` on the existing Etsy listing ID. Deletion has a separate menu and named listing/shop confirmation. Cancel sends no request. Preview, confirm and read-only reconciliation retain durable identity/snapshot/audit records; uncertain writes block another operation until checked. Orders, finance, mappings and local edits are retained. Reactivation is restricted to inactive listings with a known unexpired listing period; sold-out/expired/new drafts use the existing appropriate Etsy or publication flow, avoiding implicit restocking or paid renewal. Etsy documents [listing API scopes and lifecycle](https://developers.etsy.com/documentation/tutorials/listings/), [reactivation and expiry](https://help.etsy.com/hc/en-us/articles/360000336187-How-to-Deactivate-a-Listing), and [permanent deletion](https://help.etsy.com/hc/en-us/articles/360000344008-How-to-Delete-a-Listing).

### Local setup and verification

1. Stop the development server, run `npm run db:up`, then `npm run db:migrate`. Migration `20261207000000_shop_first_etsy_catalogue` adds the pending-onboarding marker, per-shop catalogue refresh state, retained listing-operation jobs/events, exact-workspace foreign keys and uncertainty/history guards. It preserves existing records. Deployments use `npm run db:migrate:deploy` before starting the new application version.
2. Keep the existing Etsy app credentials, stable token encryption key, actual approval record/date and own-shop account allowlists. Record only actually approved scopes in `ETSY_APP_APPROVED_SCOPES`: `shops_r listings_r` for browsing, add `listings_w` when state changes/publication are approved, and add `listings_d` only for separately authorised deletion. No new provider secrets or worker process are required.
3. For local OAuth set `BETTER_AUTH_URL=https://localhost:3000` and `ETSY_REDIRECT_URI=https://localhost:3000/api/etsy/callback`, register that exact callback with Etsy, and start `npm run dev -- --experimental-https`. Sign in through that HTTPS origin throughout.
4. Choose **Connect my Etsy shop**, optionally select an existing local shop, grant Etsy access and confirm the discovered shop. Its Listings screen imports automatically. Check an active row without any local product mapping, search/filter it, refresh, and reopen the page. For an existing identity-only connection use **Authorise Etsy listing reads**.
5. Use the shop switcher, sign out/in, and check that the selected accessible shop reopens. Keep **Local drafts and publishing** for local creation, editing, review and new-listing publication.
6. Review **Shop connection ? Listing permissions** for separately requested state-change or deletion consent. Development verification of writes must use the fixture tests/browser journey; do not use a live seller shop to test destructive actions.

Automated provider and browser verification use isolated PostgreSQL and fixture Etsy transports. Passing fixtures does not grant real app approval, register a developer callback or supply merchant consent. A live Owner must still approve the real OAuth flow. eBay's existing pilot remains separate from the ordinary working Etsy catalogue.

Reproduce the isolated checks with `npm run test:shop-first`, `npm run build`, then `npm run verify:shop-first`. The browser harness uses Chrome (`CHROME_PATH` may override its Windows default) and Git's bundled OpenSSL to generate a throwaway HTTPS certificate; it does not install a trust root. It intercepts all Etsy OAuth/API traffic in the isolated process. Reports and mobile/desktop screenshots are saved under `docs/verification/shop-first/`. Run `npm run verify:journeys` for the existing broader accessibility journey; that Home-focused harness explicitly requests its Home return path.

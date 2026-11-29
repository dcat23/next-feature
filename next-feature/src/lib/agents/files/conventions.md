## Conventions

**Layout.** Applications live in `apps/<name>`, feature libraries in
`features/<name>` (both overridable with `--directory`). A feature exposes
client-safe code from `src/index.ts` and server-only code from `src/server.ts`
(`import 'server-only'` at the top). Applications have no `index.ts`/`server.ts`
exports.

**Server/client split** (the action generator, `getUsers --file=user`):

| File | Header | Contents |
|------|--------|----------|
| `lib/types/user.ts` | none | request schema (methods with a body), `GetUsersRequest`, `GetUsersResponse`: safe for client components |
| `lib/actions/user.ts` | `import 'server-only'` | `getUsers = withApi(...)` for server components, route handlers and server code |
| `lib/actions/user.action.ts` | `'use server'` | `getUsersAction`, only with `--useHook` |
| `lib/actions/user.form.ts` | `'use server'` | `getUsersFormAction`, only with `--actionType=form` |

- Server actions (`'use server'`) exist only for calls made from client
  components, and carry the `Action` suffix. Server components call the
  server-only function directly.
- Never import a `server.ts` entry, `lib/actions/<file>.ts` or
  `lib/config/client.ts` from a client component.

**API calls and errors.** Actions call a client from `lib/config/client.ts`
(`ApiClient` from `@next-feature/client/server`, base URL from an env var) and
are wrapped in `withApi`, which returns `ApiResponse<T>`:
`{ success: true, data }` or `{ success: false, message, error }`. `error` is a
plain `ProblemDetail` (class instances don't survive a server action); turn it
back into an `ApiError` with `ApiError.of(response.error)` for `status`,
`isNotFound` and the field `errors`. Validate input with zod;
`ApiError.of(zodError)` maps issues to field errors (`'_form'` for issues
without a path). Add another backend with
`npx nx g next-feature:client-config <name> -p <project>` and call it with
`--apiClient=<name>`.

**Auth** (`feature --type=auth`, or `application --useAuth`). Backend tokens
stay in the encrypted session JWT and never reach the browser: the `session`
callback doesn't expose them. Server code reads the access token with
`getAccessToken()` from the auth feature's server entry; it throws inside
`login()`/`exchangeOAuth()`/`refresh()` (those calls obtain the tokens), so use
the tokens they receive there. OAuth/OIDC sign-ins are refused until
`exchangeOAuth()` lets the backend verify the provider's credential.

**Environment.** Each project's `lib/config/env.ts` holds a zod schema and
typed accessors; applications validate it at startup and exit listing missing
vars. Change env vars with the `dotenv` generator rather than by hand, so the
`.env*` files and `env.ts` stay in sync. `NEXT_PUBLIC_*` vars are inlined at
build time.

**UI.** Applications and `feature --type=ui` use Tailwind v4 and shadcn. Add
shadcn components with `npx nx g next-feature:component button -p ui
--componentType=ui` or `npx nx run ui:shadcn --args="button"`, never with
`shadcn init` (it rewrites `components.json` with another project's aliases).

**Dependencies.** Feature libraries declare their own dependencies in their
`package.json` (`react`/`react-dom` as peers); the build keeps declared
packages external.

**Database** (`feature --type=database`, Prisma 7 + PostgreSQL). Query through
the feature's server-only `db` (`import { db } from '<feature>/server'`), never
a new `PrismaClient`; model types for client code come from its `index.ts`.
Change `prisma/schema.prisma`, then `npx nx run <feature>:db-migrate
--name=<change>` (creates and applies a migration); deploys run
`db-migrate-deploy`. The generated client (`src/generated/prisma`) is
gitignored and built by `db-generate`, which build, dev and test run first
(Prisma 7's migrate doesn't regenerate it: run `db-generate` for a running dev
server).
`docker compose up -d postgres` starts the local database; the app using the
feature needs `DATABASE_URL` in its own `.env`.

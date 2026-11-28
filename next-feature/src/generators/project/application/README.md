# Application Generator

The Application generator creates a complete, production-ready Next.js application with full server-side rendering, API routes, TypeScript setup, logging, and optional authentication.

## Overview

The Application generator creates a full Next.js application (not a library) that's ready for development and deployment. It provides:

- **Next.js App Router** - Modern file-based routing with React Server Components
- **TypeScript Setup** - Full TypeScript support with strict mode
- **Development Tools** - ESLint, Jest, Tailwind CSS pre-configured
- **TypeScript Path Aliases** - Automatic `@app/[name]` import paths
- **Development Dependencies** - Sonner (toasts), Zod (validation), TanStack Query
- **Optional Setup** - Auth can be added during creation; API clients come with the first action (see [API clients](#api-clients))
- **Environment Configuration** - .env.local setup with auth secrets

This is ideal for creating the main web application, admin panel, dashboard, or other production-grade applications.

## Quick Start

### Basic Usage

```bash
# Create a Next.js application
npx nx g next-feature:application --name=web
```

### With Options

```bash
# Create with authentication
npx nx g next-feature:application --name=web --useAuth=true

# Custom directory
npx nx g next-feature:application --name=admin --directory=apps
```

### With Organization Scoping

```bash
# Create with scoped imports
npx nx g next-feature:application --name=web --orgName=mycompany
# Creates @mycompany/web import path
```

## Generator Options

| Option | Type | Default | Description |
|--------|------|---------|-------------|
| `--name` | string | required | Name of the application (e.g., web, admin, dashboard) |
| `--directory` | string | "apps" | Directory where application is created |
| `--useAuth` | boolean | false | Setup NextAuth.js authentication |
| `--skipLogging` | boolean | false | Skip the `@next-feature/logging` wiring (see [Logging](#logging)) |
| `--orgName` | string | - | Organization name for scoped imports (@myorg/[name]) |
| `--skipFormat` | boolean | false | Skip prettier code formatting |

### Option Details

#### `name` (required)

Name of the Next.js application. This will:
- Create directory `apps/[name]/`
- Set up TypeScript path alias `@app/[name]`
- Configure as a standalone Next.js application
- Create project.json for Nx integration

Examples: `web`, `admin`, `dashboard`, `api`, `mobile-web`

#### `directory`

Override where the application is created. Default is `apps/`.

```bash
# Create in apps/ (default)
npx nx g next-feature:application --name=web

# Create in custom location
npx nx g next-feature:application --name=web --directory=projects
```

#### API clients

There's no option for this on the application itself. The app's first action creates `lib/config/client.ts` with a default `api` client, registers `<NAME>_API_URL` in `.env`/`.env.example` and `lib/config/env.ts`, and adds `@next-feature/client` (which brings axios). To set it up before any action, or to add more clients, use the [client-config generator](../../misc/client-config/README.md):

```bash
npx nx g next-feature:client-config -p web            # WEB_API_URL
npx nx g next-feature:client-config payments -p web   # PAYMENTS_API_URL
```

#### `useAuth`

Include NextAuth.js authentication setup.

```bash
npx nx g next-feature:application --name=web --useAuth=true
```

This adds:
- the NextAuth route handler (`app/api/auth/[...nextauth]/route.ts`), from the sibling `auth` feature (created if missing; see the [feature generator](../feature/README.md#auth-type--additional-files) for its callbacks, token refresh and `getAccessToken()`)
- `SessionProvider` in `app/providers.tsx`
- `proxy.ts` wrapped in the auth feature's `auth()` (see [Proxy](#proxy))
- `.env` entries for `NEXTAUTH_URL` and `AUTH_SECRET` (generated). Outside Vercel, also set `AUTH_URL` and `AUTH_TRUST_HOST=true`
- `.env.example` entries for the OAuth providers' `AUTH_GITHUB_ID`/`AUTH_GITHUB_SECRET` and `AUTH_GOOGLE_ID`/`AUTH_GOOGLE_SECRET`. OAuth sign-ins are refused until the auth feature's `exchangeOAuth()` is implemented

#### `orgName`

Create scoped package with organization name.

```bash
# Creates @mycompany/web import path
npx nx g next-feature:application --name=web --orgName=mycompany

# tsconfig.base.json will include:
# "@mycompany/web/*": ["apps/web/src/*"]
```

## What Gets Created

### Directory Structure

```
apps/[name]/
├── src/
│   ├── app/
│   │   ├── layout.tsx             # Root layout
│   │   ├── page.tsx               # Home page
│   │   ├── error.tsx              # Error boundary (reports via the browser logger)
│   │   ├── api/
│   │   │   ├── health/route.ts    # Liveness probe: 200 { status: 'ok' }
│   │   │   ├── ready/route.ts     # Readiness probe: runs lib/config/health.ts checks, 503 on failure
│   │   │   ├── log/route.ts       # Browser log beacon endpoint (unless --skipLogging)
│   │   │   └── auth/              # NextAuth routes (if --useAuth)
│   │   │       └── [...nextauth]/route.ts
│   │   └── [slug]/
│   │       └── page.tsx           # Dynamic routes
│   ├── instrumentation.ts         # registerPino() on the Node.js runtime
│   ├── proxy.ts                   # Next.js proxy (auth() with --useAuth)
│   ├── lib/
│   │   ├── config/logging.ts      # createPinoOptions({ service: '[name]' }) + server logger
│   │   ├── config/health.ts       # readinessChecks run by /api/ready
│   │   ├── actions/               # Server actions
│   │   ├── components/            # React components
│   │   ├── stores/                # Zustand stores
│   │   ├── types/                 # TypeScript types
│   │   ├── constants/             # Constants and enums
│   │   └── utils/                 # Utility functions
│   ├── public/                    # Static assets
├── .env.local                     # Environment variables
├── .env.example                   # Environment template
├── .eslintrc.json
├── components.json                # shadcn config (aliases point at this app)
├── jest.config.ts
├── next.config.js
├── postcss.config.js              # @tailwindcss/postcss (Tailwind v4, configured in app/global.css)
├── tsconfig.json
├── package.json
└── project.json                   # Nx project configuration
```

### TypeScript Path Aliases

After creating an application, your `tsconfig.base.json` includes:

```json
{
  "compilerOptions": {
    "paths": {
      "@app/[name]/*": ["apps/[name]/src/*"]
    }
  }
}
```

This enables clean imports throughout the application:

```typescript
import { getUser } from '@app/[name]/lib/actions'
import { useAuthStore } from '@app/[name]/lib/stores'
```

### Default Dependencies

All applications include:

```json
{
  "dependencies": {
    "@tanstack/react-query": "^5.x.x",
    "sonner": "^0.x.x",
    "zod": "^3.x.x"
  }
}
```

- **@tanstack/react-query** - Data fetching and caching
- **sonner** - Toast notifications
- **zod** - TypeScript-first schema validation

### Optional Dependencies

#### With an API client (first action or `client-config`)

```json
{
  "dependencies": {
    "@next-feature/client": "^0.x.x"
  }
}
```

#### With `--useAuth`

```json
{
  "dependencies": {
    "next-auth": "^5.x.x"
  }
}
```

### Environment Configuration

A `.env.local` file is created with initial configuration:

```env
NEXTAUTH_URL=http://localhost:4200
AUTH_SECRET=[generated-secret]
```

And `.env.example` for documentation:

```env
# Application URL
NEXTAUTH_URL=http://localhost:4200

# NextAuth configuration
AUTH_SECRET=your-secret-here

# API configuration (if using Axios)
NEXT_PUBLIC_API_URL=http://localhost:3000
```

`lib/config/env.ts` is generated alongside these files and gets a typed `<NAME>_API_URL` accessor once an API client exists (see [API clients](#api-clients)), kept in sync by the [dotenv generator](../../misc/dotenv/README.md)'s marker-based sync. Add further vars later with `npx nx g next-feature:dotenv --projectName=[name] --set=KEY=VALUE`.

#### Validation at startup

`instrumentation.ts` checks the environment against `lib/config/env.ts`'s zod schema when the Node.js server starts (`lib/config/validate-env.ts`). If a variable is missing or invalid, the server logs every failing variable and exits with code 1, so a misconfigured deployment fails its start and health check instead of the first request that reads the variable:

```
Invalid environment variables (see lib/config/env.ts and .env.example):
  - WEB_API_URL: Required
```

- **What's required:** whatever the schema requires: `<NAME>_API_URL` per API client, plus `AUTH_SECRET` with `--useAuth` (`NEXTAUTH_URL` isn't: Auth.js infers it on Vercel). Optional variables (`z.string().optional()`, documented in `.env.example` only, e.g. `LOGGING_SERVICE_NAME`) pass when unset. Tighten a schema entry (`z.string().url()`) to also reject bad values.
- **`next build` isn't checked** (`NEXT_PHASE`): runtime-only variables usually aren't set in CI or image builds.
- **`NEXT_PUBLIC_*` variables aren't checked at startup:** Next.js inlines them into the build, so they may be absent where the server runs (e.g. a Docker image built with build args).
- **Where the server reads them:** `nx serve` and `next start` in the app directory load its `.env`; the build output (`dist/apps/[name]`), Docker images and Vercel don't, so set the variables in that environment (compose `env_file`, `docker run --env-file`, Vercel project settings).

### Logging

Unless `--skipLogging` is set, the app is wired to the published [`@next-feature/logging`](../feature/README.md#logging-type--additional-files) library:

| File | Purpose |
|------|---------|
| `instrumentation.ts` | Registers [tracing](#tracing) when an OTLP endpoint is configured; on the Node.js runtime, calls the library's `registerPino()` with this app's options (pino-http request logging) |
| `lib/config/tracing.ts` | `registerTracing()`: `@vercel/otel`'s `registerOTel({ serviceName: '[name]' })`, only when an OTLP endpoint is set |
| `lib/config/logging.ts` | This app's pino options, `createPinoOptions({ service: '[name]' })`, and a server `logger` built from them. Customise the level or service here |
| `app/api/log/route.ts` | Receives the browser logger's beacons and writes them to the server logger |
| `app/error.tsx` | Reports render errors with the browser logger (`console.error` with `--skipLogging`) |
| `app/layout.tsx` | Renders `GlobalErrorHandler` (a `'use client'` component from the package) to log `window` errors and unhandled rejections |

Both logging env vars are **optional overrides**. Their defaults live in code, so they are only listed in `.env.example` under `### LOGGING ###`, not set in `.env`:

| Variable | Default | Set it when |
|----------|---------|-------------|
| `NEXT_PUBLIC_LOGGING_BEACON_PATH` | `/api/log` (`DEFAULT_LOGGING_BEACON_PATH`) | you move or rename `app/api/log/route.ts`. Inlined at build time, so rebuild after changing it |
| `LOGGING_SERVICE_NAME` | the `service` passed in `lib/config/logging.ts` (the app name) | one build is deployed as several services, or the name should differ per environment. Read at runtime |

The route's URL comes from its file location, not from the env var: if you set `NEXT_PUBLIC_LOGGING_BEACON_PATH`, move the route to match.

### Tracing

With logging (unless `--skipLogging`), the app also gets OpenTelemetry tracing over OTLP, **off until an endpoint is configured**. `instrumentation.ts` calls `registerTracing()` from `lib/config/tracing.ts`, which registers [`@vercel/otel`](https://github.com/vercel/otel) only when `OTEL_EXPORTER_OTLP_ENDPOINT` (or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`, or Vercel's OpenTelemetry integration, `VERCEL_OTEL_ENDPOINTS`) is set and `OTEL_SDK_DISABLED` isn't `true`. Without one nothing is registered: nothing is exported, no trace headers are sent, and the app behaves as without tracing (`@vercel/otel` would otherwise export to `localhost:4318`).

Once enabled, a trace covers:
- Next.js' own spans for each request, route handler and render, and `fetch` calls
- every outgoing `fetch` and `http`/`https` request, including the `ApiClient`'s (axios uses `node:http`): `@vercel/otel`'s fetch instrumentation records a CLIENT span per request. W3C `traceparent` goes to the backends in `propagateContextUrls()` (`lib/config/tracing.ts`), by default every `<NAME>_API_URL`, so the backend's spans join the trace. Add other backends you call there; other URLs get no trace headers
- server log lines from `@next-feature/logging`, which carry the active span's `trace_id` / `span_id`

Configuration uses the standard OpenTelemetry variables only, so any OTLP backend works (Grafana Tempo/Cloud, Honeycomb, Datadog, New Relic, Axiom, an OpenTelemetry Collector, ...). They're documented in `.env.example` under `### TRACING ###`:

| Variable | Example | Purpose |
|----------|---------|---------|
| `OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4318`, `https://api.honeycomb.io` | Turns tracing on. OTLP over HTTP: traces go to `<endpoint>/v1/traces` |
| `OTEL_EXPORTER_OTLP_HEADERS` | `x-honeycomb-team=<key>`, `Authorization=Bearer <token>` | The backend's credentials (comma-separated `key=value` pairs) |
| `OTEL_SERVICE_NAME` | `[name]` | Overrides the service name passed in `lib/config/tracing.ts` |
| `OTEL_EXPORTER_OTLP_PROTOCOL` | `http/protobuf` (default), `http/json` | gRPC isn't supported by `@vercel/otel` |
| `OTEL_TRACES_SAMPLER` / `OTEL_TRACES_SAMPLER_ARG` | `parentbased_traceidratio` / `0.1` | Sample a share of traces in busy production apps |

They're read at runtime, so set them per environment (Docker `env_file`, Vercel project settings) without rebuilding. To try it locally, run a collector or Jaeger (`docker run -p 16686:16686 -p 4318:4318 jaegertracing/jaeger`, UI on port 16686) and set `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` in `.env`.

The app's dependencies include `@vercel/otel` and its OpenTelemetry peers, on `@opentelemetry/api` 1.9 (the stable 2.x SDK packages don't accept 1.10 yet). Sentry and vendor SDKs aren't wired; most vendors accept OTLP directly.

## Common Workflows

### Workflow 1: Simple Web Application

```bash
# 1. Create web app
npx nx g next-feature:application --name=web

# 2. Create components
npx nx g next-feature:component --name=Hero --componentType=component --projectName=web
npx nx g next-feature:component --name=Navigation --componentType=component --projectName=web

# 3. Create pages
npx nx g next-feature:component --name=About --componentType=page --projectName=web

# 4. Create utilities
npx nx g next-feature:utility --name=helpers --projectName=web
```

### Workflow 2: Full-Stack App with Auth and API

```bash
# 1. Create app with authentication
npx nx g next-feature:application --name=web --useAuth=true

# 2. Create feature for users
npx nx g next-feature:feature --name=users --projectName=web

# 3. Create API action
npx nx g next-feature:action --name=getUser --actionType=api --projectName=web

# 4. Create types
npx nx g next-feature:data-type --name=User --projectName=web

# 5. Create components
npx nx g next-feature:component --name=UserProfile --projectName=web

# 6. Create store
npx nx g next-feature:store --name=userStore --projectName=web
```

### Workflow 3: Admin Dashboard

```bash
# 1. Create admin app
npx nx g next-feature:application --name=admin --useAuth=true

# 2. Create dashboard feature
npx nx g next-feature:feature --name=dashboard --projectName=admin

# 3. Create data fetching
npx nx g next-feature:action --name=getDashboardData --actionType=api --projectName=admin

# 4. Create dashboard components
npx nx g next-feature:component --name=DashboardLayout --componentType=layout --projectName=admin
npx nx g next-feature:component --name=MetricsCard --componentType=card --projectName=admin

# 5. Create analytics store
npx nx g next-feature:store --name=analyticsStore --projectName=admin
```

## Development Commands

### Run Development Server

```bash
# Watch mode with live reload
npx nx serve [name]

# Or use Next.js directly
cd apps/[name]
npm run dev
```

### Build Application

```bash
npx nx build [name]
```

### Run Tests

```bash
npx nx test [name]
```

### Lint Code

```bash
npx nx lint [name]
```

### Export Static Site

```bash
cd apps/[name]
npm run build
npm run export
```

## Generating Code in Applications

### Server Actions

```bash
npx nx g next-feature:action \
  --name=getUser \
  --actionType=api \
  --projectName=[name] \
  --useTypes \
  --useConstant
```

### React Components

```bash
npx nx g next-feature:component \
  --name=UserProfile \
  --componentType=component \
  --projectName=[name]
```

### API Routes

```bash
# Create Next.js API route
cd apps/[name]/src/app/api
mkdir users
touch users/route.ts
```

### Styles and shadcn

Tailwind CSS v4 is configured in CSS: `app/global.css` (`src/app/global.css` with `useSrc`) imports `tailwindcss` and `@source`s `features/`, so classes used only by feature libraries' components (e.g. a `ui` feature's shadcn components) are generated too. There's no `tailwind.config.js` and no CSS module; `postcss.config.js` only loads `@tailwindcss/postcss`.

`components.json` points shadcn at this app (aliases under the app's import path, CSS in `app/global.css`). After installing dependencies, the generator installs the style base with `shadcn add index`: the packages every component imports (`class-variance-authority`, `cn`, `lucide-react`, `radix-ui`, plus `tw-animate-css`), `cn()` at the `utils` alias and the theme in `app/global.css`. It needs the network; `--skipShadcn` skips it, and the `shadcn` target installs it before the first `add`. Then:

```bash
npx nx run [name]:shadcn --args="button"
```

Avoid `shadcn init` (`--args="init --force"`): it rewrites `components.json`, and in an Nx workspace its aliases come from the first tsconfig path, i.e. possibly another project. Change the style with `--action=apply --preset=<preset>`.

### Health checks

Every app gets two probe routes, both `force-dynamic`, `Cache-Control: no-store`, outside the proxy's matcher (so auth redirects never apply) and not logged when they succeed:

| Route | Use for | Response |
|-------|---------|----------|
| `/api/health` | Liveness: Docker `HEALTHCHECK`, Kubernetes `livenessProbe`, uptime monitors | Always `200 { "status": "ok" }`; no dependencies, so a slow backend never restarts a healthy instance |
| `/api/ready` | Readiness: Kubernetes `readinessProbe`, load balancer target health | `200 { "status": "ok", "checks": { "api": "ok" } }`, or `503` with `"status": "error"` and the failing checks |

Readiness runs the checks in `lib/config/health.ts` in parallel. A check resolves when its dependency is usable and throws (or times out after `READINESS_TIMEOUT_MS`, 2 s) when it isn't. The response only names the checks; the errors are logged at `warn`. There are none by default; add the dependencies the app can't serve requests without:

```typescript
// lib/config/health.ts
import api from './client';

export const readinessChecks: Record<string, ReadinessCheck> = {
  api: () => api.get('/actuator/health'),
};
```

### Docker

`npx nx g next-feature:docker [name]` adds a Dockerfile (standalone server, non-root), the workspace `.dockerignore` and the app's service in the root `compose.yaml`. See the [docker generator](../../misc/docker/README.md).

### Vercel

`npx nx g next-feature:vercel [name]` writes `vercel.json` for deploying the app from this workspace (install at the workspace root, `nx build`, Nx's output directory) and skips deployments of commits that don't affect the app. Set the Vercel project's Root Directory to the app. See the [vercel generator](../../misc/vercel/README.md).

### CI/CD

`npx nx g next-feature:cicd --docker=[name]` or `--vercel=[name]` adds a GitHub Actions workflow that deploys the app after CI passes on the main branch, when the app is affected (Docker: image pushed to ghcr.io; Vercel: CLI production and preview deploys). See the [cicd generator](../../misc/cicd/README.md).

### Proxy

Every app gets a `proxy.ts` (Next.js 16's renamed middleware) next to `instrumentation.ts`. Its matcher runs it for all API routes and every page, skipping Next.js internals (`_next`), the health probes (`/api/health`, `/api/ready`) and static files unless they appear in the search params:

```typescript
export const config = {
  matcher: [
    // Skip Next.js internals, the health probes (/api/health, /api/ready) and
    // all static files, unless found in search params
    '/((?!_next|api/(?:health|ready)(?:/|$)|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    // Always run for API routes, except the health probes
    '/(api/(?!(?:health|ready)(?:/|$)).*)',
  ],
};
```

Without `--useAuth` the proxy passes every request through. With `--useAuth` it's wrapped in the auth feature's `auth()`. Next.js 16 runs the proxy on the Node.js runtime and allows `server-only` imports there, so it uses the same NextAuth instance as the rest of the app:

```typescript
import { auth } from '@feature/auth/server';

export const proxy = auth((request) => {
  // request.auth is the session (null when signed out)
  return NextResponse.next();
});
```

That reads the session on each matched request and runs the `jwt` callback, so an expired access token is refreshed and the cookie saved before server components render. It doesn't redirect anyone by default (with a custom handler, next-auth ignores a `false` from `authorized`): add route protection in the handler. The proxy only covers matched routes, so server actions, route handlers and data access still check `auth()` themselves.

## Database Integration

### Setup Prisma

```bash
# Install Prisma
npm install @prisma/client
npm install -D prisma

# Initialize Prisma
npx prisma init

# Create migrations
npx prisma migrate dev --name init
```

### Use with Server Actions

```typescript
// apps/[name]/src/lib/actions/user.ts
import 'server-only'

import { prisma } from '@/lib/prisma'

export async function getUsers() {
  try {
    const users = await prisma.user.findMany()
    return { success: true, data: users }
  } catch (error) {
    return { success: false, error: error.message }
  }
}
```

> Actions are `server-only`: call them from server components, route handlers or other server code. Client components go through a `'use server'` wrapper (`<file>.action.ts`, generated with `--useHook`) or a form action (`<file>.form.ts`, generated with `--actionType=form`).

## Deployment

See the [production deployment guide](../../../../DEPLOYMENT.md): choosing Docker or Vercel, the environment variables per environment, logging, tracing and health checks, and CI/CD. The generators:

```bash
npx nx g next-feature:docker [name]                 # Dockerfile, .dockerignore, compose.yaml service
npx nx g next-feature:vercel [name]                 # vercel.json
npx nx g next-feature:cicd --docker=[name]          # or --vercel=[name]: GitHub Actions deploys after CI
```

## Best Practices

### 1. Organize by Feature

Create feature directories within your application:

```
apps/[name]/src/lib/
├── actions/
│   ├── users/
│   ├── products/
│   └── billing/
└── components/
    ├── users/
    ├── products/
    └── billing/
```

### 2. Use Server Components by Default

Leverage React Server Components for better performance:

```typescript
// app/page.tsx - Server component by default
export default async function Home() {
  const data = await fetchData()
  return <div>{/* content */}</div>
}

// app/components/interactive.tsx - Client component when needed
'use client'

export function InteractiveButton() {
  return <button>Click me</button>
}
```

### 3. Environment Variables

Use `.env.local` for secrets:

```env
DATABASE_URL=postgresql://...
API_SECRET=secret-key
```

Use `NEXT_PUBLIC_` prefix for client-side variables:

```env
NEXT_PUBLIC_API_URL=https://api.example.com
```

### 4. Error Handling

Create centralized error handling:

```typescript
// lib/actions/user.ts
import 'server-only'

import { ApiError } from '@next-feature/client'

export async function getUser(id: string) {
  try {
    // ... fetch logic
  } catch (error) {
    const apiError = ApiError.of(error)
    return { success: false, error: apiError.problemDetail }
  }
}
```

> Actions are `server-only`: call them from server components, route handlers or other server code. Client components go through a `'use server'` wrapper (`<file>.action.ts`, generated with `--useHook`) or a form action (`<file>.form.ts`, generated with `--actionType=form`).

## Troubleshooting

### Issue: Port already in use

**Solution:** Use different port:

```bash
npx nx serve [name] -- --port 3001
```

### Issue: Build fails with TypeScript errors

**Solution:** Check types:

```bash
npx nx build [name]
# Fix errors shown in output
```

### Issue: Styles not applying

**Solution:** Tailwind CSS v4 is configured in `app/global.css` (there's no `tailwind.config.js`). Check that it imports `tailwindcss`, that its `@source` covers the directories whose components use the classes (feature libraries are under `features/`), and that the shadcn theme is installed (`@import "shadcn/tailwind.css"`; otherwise run `npx nx run <app>:shadcn --action=init`).

### Issue: Environment variables not loaded

**Solution:** Check .env.local file:

```bash
cat apps/[name]/.env.local
```

## Comparison: Application vs Feature

| Aspect | Application | Feature |
|--------|-------------|---------|
| Directory | `apps/[name]/` | `libs/[name]/` or `apps/[name]/` |
| Use Case | Standalone app | Reusable code |
| Next.js | Full setup | Library structure |
| Entry Point | `app/` router | `src/index.ts` |
| Deployment | Deployed directly | Imported by apps |
| Imports | `@app/[name]` | `@feature/[name]` |

## See Also

- [Feature Generator](../feature/README.md) - Create feature libraries
- [Preset Generator](../preset/README.md) - Quick initial setup
- [Action Generator](../../code/action/README.md) - Server actions
- [Dotenv Generator](../../misc/dotenv/README.md) - Manage .env* vars and env.ts
- [next-feature Plugin](../../README.md) - All generators
- [NextFeature](../../../README.md) - Main documentation

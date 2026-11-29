## 0.2.4 (2026-11-29)

### 🚀 Features

- **action:** add a database action type ([#39](https://github.com/dcat23/next-feature/issues/39), [#69](https://github.com/dcat23/next-feature/issues/69))
- **database:** generate a database feature library (kind: prisma) ([#39](https://github.com/dcat23/next-feature/issues/39), [#68](https://github.com/dcat23/next-feature/issues/68))
- **preset:** ship an agent skill and AGENTS.md into generated workspaces ([#66](https://github.com/dcat23/next-feature/issues/66))
- **preset:** configure Nx's MCP server in generated workspaces ([#67](https://github.com/dcat23/next-feature/issues/67))

### ❤️ Thank You

- Devin Catuns

## 0.2.3 (2026-11-29)

### 🚀 Features

- **application:** generate health and readiness routes ([#60](https://github.com/dcat23/next-feature/issues/60))
- **application:** validate environment variables at startup ([#62](https://github.com/dcat23/next-feature/issues/62))
- **cicd:** generate GitHub Actions workflows for generated workspaces ([#58](https://github.com/dcat23/next-feature/issues/58))
- **docker:** generate a Dockerfile, .dockerignore and compose service for applications ([#56](https://github.com/dcat23/next-feature/issues/56))
- **logging:** add OpenTelemetry tracing correlated with pino logs ([#59](https://github.com/dcat23/next-feature/issues/59))
- **vercel:** generate vercel.json for applications ([#57](https://github.com/dcat23/next-feature/issues/57))

### 🩹 Fixes

- **application:** remove @nx/next's sample hello route ([427ed97](https://github.com/dcat23/next-feature/commit/427ed97))
- **application:** propagate trace context to the app's API backends ([f3ac2ee](https://github.com/dcat23/next-feature/commit/f3ac2ee))
- **client:** make ApiClient's OpenTelemetry spans opt-in ([21d7038](https://github.com/dcat23/next-feature/commit/21d7038))

### ❤️ Thank You

- Devin Catuns

## 0.2.2 (2026-11-02)

### 🚀 Features

- **auth:** exchange OAuth sign-ins with the backend ([#52](https://github.com/dcat23/next-feature/issues/52))

### 🩹 Fixes

- **application:** configure Tailwind v4 in CSS and install the shadcn style base ([342de75](https://github.com/dcat23/next-feature/commit/342de75))
- **feature:** install the shadcn style base without init ([#35](https://github.com/dcat23/next-feature/issues/35))

### ❤️ Thank You

- Devin Catuns

## 0.2.1 (2026-11-01)

### 🚀 Features

- **application:** generate proxy.ts, wrapped in auth() with --useAuth ([99c2eff](https://github.com/dcat23/next-feature/commit/99c2eff))
- **client-config:** support multiple named clients and create a missing project ([#27](https://github.com/dcat23/next-feature/issues/27))
- **feature:** keep 'use client' boundaries in built feature libraries; export useApiError and ApiErrorBoundary ([#25](https://github.com/dcat23/next-feature/issues/25))
- **logging:** make the logging env vars optional and add createPinoOptions ([#26](https://github.com/dcat23/next-feature/issues/26))

### 🩹 Fixes

- **action:** remove the unimplemented db action type ([#39](https://github.com/dcat23/next-feature/issues/39))
- **auth:** bump next-auth to 5.0.0-beta.32 for Next 16 ([e380964](https://github.com/dcat23/next-feature/commit/e380964))
- **auth:** keep backend tokens out of the session and harden the callbacks ([#50](https://github.com/dcat23/next-feature/issues/50))
- **client:** scope ApiClient token refresh per token and retry only idempotent methods ([#38](https://github.com/dcat23/next-feature/issues/38))
- **client-config:** declare @next-feature/client in feature libraries and deprecate unused options ([#40](https://github.com/dcat23/next-feature/issues/40))
- **core:** resolve updateDependencies projectRoot and allow raising installed versions ([#28](https://github.com/dcat23/next-feature/issues/28))
- **core:** apply the irregular and uncountable word lists in singularize/pluralize ([ee4e091](https://github.com/dcat23/next-feature/commit/ee4e091))
- **create-next-feature:** align create-nx-workspace with Nx 22.4.3 ([6da2b31](https://github.com/dcat23/next-feature/commit/6da2b31))

### ❤️ Thank You

- Devin Catuns

## 0.2.0 (2026-11-01)

### 🩹 Fixes

- **client:** keep zod issues without a path under FORM_ERROR_KEY ([#20](https://github.com/dcat23/next-feature/issues/20))
- **feature:** externalize whatever a feature's package.json declares ([#21](https://github.com/dcat23/next-feature/issues/21))

### ❤️ Thank You

- Devin Catuns

## 0.2.0-beta.0 (2026-11-01)

### 🚀 Features

- ⚠️  **client:** return a serializable ProblemDetail from withApi ([6285894](https://github.com/dcat23/next-feature/commit/6285894))
- ⚠️  **code:** require projectName instead of falling back to a base project ([7894969](https://github.com/dcat23/next-feature/commit/7894969))
- ⚠️  **feature:** apply server-only boundaries to client and logging features ([66aa971](https://github.com/dcat23/next-feature/commit/66aa971))
- **feature:** externalize and declare published library dependencies ([aa6b96d](https://github.com/dcat23/next-feature/commit/aa6b96d))
- ⚠️  **feature:** remove the base feature type ([77088b1](https://github.com/dcat23/next-feature/commit/77088b1))

### 🩹 Fixes

- **client:** detect axios and zod errors by shape; key zod errors by full path ([6d9525d](https://github.com/dcat23/next-feature/commit/6d9525d))
- **component:** import ApiResponse from clientPackage in form components ([88320eb](https://github.com/dcat23/next-feature/commit/88320eb))

### ⚠️  Breaking Changes

- **feature:** remove the base feature type  ([77088b1](https://github.com/dcat23/next-feature/commit/77088b1))
  --type=base is rejected; use --type=generic (the default).
  nx g next-feature:feature no longer defaults --name to "base".
- **code:** require projectName instead of falling back to a base project  ([7894969](https://github.com/dcat23/next-feature/commit/7894969))
  code generators no longer default projectName to 'base'.
  Pass --projectName (-p) or set
  generators["next-feature"].<generator>.projectName in nx.json.
- **client:** return a serializable ProblemDetail from withApi  ([6285894](https://github.com/dcat23/next-feature/commit/6285894))
  ApiResponse.error is now a ProblemDetail, not an ApiError.
  Use ApiError.of(response.error) for status helpers.
- **feature:** apply server-only boundaries to client and logging features  ([66aa971](https://github.com/dcat23/next-feature/commit/66aa971))
  ApiClient is no longer exported from @next-feature/client.
  Import it from @next-feature/client/server (lib/config/client.ts generated by
  earlier versions must update this import). Importing @next-feature/client/server
  or @next-feature/logging/server from a client component now fails the build.

### ❤️ Thank You

- Devin Catuns

## 0.1.4 (2026-10-31)

### 🩹 Fixes

- **e2e:** get local registry e2e running on Nx 22 and pnpm 11 ([86d7b4e](https://github.com/dcat23/next-feature/commit/86d7b4e))

### ❤️ Thank You

- Devin Catuns

## 0.1.4-beta.1 (2026-10-21)

### 🚀 Features

- **action:** split actions into server-only functions, client-safe contracts and use server wrappers ([478690b](https://github.com/dcat23/next-feature/commit/478690b))
- **code:** guard server entrypoints with server-only and expose projectType ([b904ff6](https://github.com/dcat23/next-feature/commit/b904ff6))
- **declaration:** export client-safe declarations from index ([1951bf5](https://github.com/dcat23/next-feature/commit/1951bf5))

### 🩹 Fixes

- **action:** only import withApi for api and form actions ([5fa5557](https://github.com/dcat23/next-feature/commit/5fa5557))
- **application:** externalize pino-http in next.config ([9a57cef](https://github.com/dcat23/next-feature/commit/9a57cef))
- **ui:** leave cn() and component dependencies to shadcn ([82a06f1](https://github.com/dcat23/next-feature/commit/82a06f1))

### ❤️ Thank You

- Devin Catuns

## 0.1.4-beta.0 (2026-10-20)

### 🚀 Features

- **shadcn:** add action and preset options to the shadcn executor ([9fb5b0d](https://github.com/dcat23/next-feature/commit/9fb5b0d))

### ❤️ Thank You

- Devin Catuns
## Workflow

Generate first, then edit. The generators write the boilerplate, wiring and
exports the conventions below rely on, so don't hand-write a feature, action,
hook, store, component or API client they can produce.

1. **Map the request to generator calls.** A typical "users page backed by the
   API" request is:

   ```bash
   npx nx g next-feature:feature users
   npx nx g next-feature:action getUsers -p users --useTypes --useHook
   npx nx g next-feature:component UserList -p users
   npx nx g next-feature:component users -p web --componentType=page --inferPath
   ```

   Each code generator needs a target project (`-p <project>`, or the default
   in `nx.json` under `generators["next-feature"].<generator>.projectName`). A
   named feature that doesn't exist yet is created.
2. **Preview** every call with `--dry-run` and check the file list. `--help`
   shows every option (`npx nx g next-feature:action --help`).
3. **Apply** the same calls without `--dry-run`. Chained generators run
   automatically: the first action creates `lib/config/client.ts` and its
   `<PROJECT>_API_URL` env var, `--useTypes` writes the request/response
   contract, `--useHook` writes the TanStack Query hook and its `'use server'`
   wrapper.
4. **Fill in the stubs** following the comments in the generated files:
   action bodies (endpoint, request mapping), the types in `lib/types/`, and
   for an `auth` feature `login()`, `exchangeOAuth()` and `refresh()` in
   `lib/auth/backend.ts`. Keep the generated structure, imports and exports.
5. **Set the env vars** the generators registered (`.env.example` lists them)
   with `npx nx g next-feature:dotenv -p <project> --set KEY=value`, which also
   keeps `lib/config/env.ts` in sync.
6. **Verify:** `npx nx run-many -t lint test build -p <projects>`.

Ask before hand-writing something no generator covers.

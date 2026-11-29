---
name: regen-features
description: Regenerate features/client (@next-feature/client) and features/logging (@next-feature/logging) from the feature generator's client/logging templates, keeping their release version, repository field and release config. Use after changing anything under next-feature/src/generators/project/feature/files/{client,logging,base} or the feature generator, or when asked to regenerate the features.
---

# regen-features

`features/client` and `features/logging` are generator output, published to npm
as `@next-feature/client` and `@next-feature/logging`. Edits go into the
templates (`next-feature/src/generators/project/feature/files/`), then the
features are regenerated. Never hand-edit a feature without the matching
template change.

With the templates unchanged, a regeneration differs from what's committed in
exactly two ways (verified 2026-11-29), and both get restored:

- the feature `package.json` (the generator writes version `0.0.1` and no
  `repository`)
- the repo-only specs, which aren't in the templates and are deleted:
  `client/src/lib/{client,tracing}.spec.ts`,
  `client/src/lib/actions/with-api.spec.ts`, `client/src/lib/utils/prisma.spec.ts`,
  `logging/src/lib/tracing.spec.ts`

(`features/*/.env` is gitignored local config: the generator rewrites it,
which doesn't matter.)

## 1. Preflight

```bash
git status --short -- features tsconfig.base.json package.json pnpm-lock.yaml
```

Must be clean (stash or ask otherwise). Worktrees inside the repo must be
gitignored (`.claude/worktrees` is) or every `nx g` fails with "duplicate
project names".

## 2. Back up and remove

```bash
rm -rf tmp/regen-backup && mkdir -p tmp/regen-backup   # tmp/ is gitignored
cp -a features/client features/logging tmp/regen-backup/
cp package.json tsconfig.base.json pnpm-lock.yaml tmp/regen-backup/
rm -rf features/client features/logging
# the generator refuses an import path that is already mapped
sed -i '/"@next-feature\/\(client\|logging\)/d' tsconfig.base.json
```

## 3. Generate

```bash
CI=true timeout 900 npx nx g next-feature:feature --name=client --type=client \
  --directory=features/client --orgName=next-feature --no-interactive
CI=true timeout 900 npx nx g next-feature:feature --name=logging --type=logging \
  --directory=features/logging --orgName=next-feature --no-interactive
```

Each run writes its files, then runs a `pnpm install` that step 4 throws away
(the generator has no skip-install option). `CI=true` is required: without it,
pnpm 11 can wait on a confirmation prompt with no TTY and hang indefinitely
(seen: 42 minutes). With it, a run takes about a minute. If it still hangs,
check that `features/<name>` was written, then kill the `pnpm install` and
continue. The client run's install fails with `ERR_PNPM_WORKSPACE_PKG_NOT_FOUND`
for `@next-feature/logging` (removed in step 2, and the root depends on it):
expected, its files are already written and the logging run's install passes.

## 4. Restore what the generator doesn't know

```bash
for p in client logging; do
  diff tmp/regen-backup/$p/package.json features/$p/package.json   # note intended changes
  cp tmp/regen-backup/$p/package.json features/$p/package.json
done
git ls-files -d -- 'features/*.spec.ts' | xargs -r git restore --   # repo-only specs
cp tmp/regen-backup/package.json tmp/regen-backup/tsconfig.base.json tmp/regen-backup/pnpm-lock.yaml .
pnpm install --frozen-lockfile     # resyncs node_modules; fails if a restored file and the lockfile disagree
git restore .gitignore             # Nx's library generator strips its trailing newline
git status --short -- package.json pnpm-lock.yaml tsconfig.base.json .gitignore   # empty
```

- Specs: if the template change also changes a spec's subject, update the spec
  to match (it's tested in step 6). Any other deleted file (`git ls-files -d`)
  is a file the templates no longer produce: either that's intended, or it's
  drift (see step 5).

- Feature `package.json`: the generator writes version `0.0.1` and no
  `repository`. The committed file goes back; then re-apply by hand only what
  the template change intends (a new dependency or export, seen in the diff).
- Root `package.json`: the generator adds app-level packages it would need in a
  fresh workspace (`axios`, `zod`, `sonner`, `server-only`, eslint-config-next,
  testing-library, jsdom, ...). The repo doesn't declare them at the root, so
  they're restored away. If the template change needs a new root dependency,
  add just that one and run `pnpm install` (CI uses `--frozen-lockfile`).
- `tsconfig.base.json`: step 2 removed the six `@next-feature/*` paths. The
  generator re-adds them, but the backup is restored to rule out any change in
  order or form.

## 5. Review the diff

```bash
git status --short -- features
git add -N features && git diff --stat -M -- features
```

Expected: only the changes your template edit implies (with no template
change, nothing at all). `project.json` keeps the
`nx-release-publish` (`packageRoot: dist/{projectRoot}`) and `release.version`
config (the generator adds `{projectRoot}` to `manifestRootsToUpdate`). Anything
else that changed is template drift: either a template was edited without
regenerating before, or a feature was hand-edited. Report it rather than
silently keeping or reverting it.

## 6. Verify

```bash
npx nx run-many -t build lint test -p client logging --skip-nx-cache
```

Then check the built entry points stay external/`'use client'` as expected
(`dist/features/<name>/*.js`). Delete the backup when done.

Mention "regenerate features/client and features/logging" in the commit body.

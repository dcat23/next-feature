---
name: e2e
description: Run the next-feature local-registry e2e suite (next-feature-e2e) and restore the four package.json versions it leaves at 0.0.0-e2e. Use before a stable release, after changing templates that the e2e covers (feature/application/docker/tracing/shadcn), or when asked to "run e2e".
---

# e2e

`npx nx e2e next-feature-e2e` builds every package, starts verdaccio
(`tools/scripts/start-local-registry.ts`), runs `nx release version 0.0.0-e2e`
without committing, publishes to the local registry, then generates, installs,
builds and serves a workspace in `tmp/`. It never restores the versions, and
committing them breaks `nx release` (it happened once, in PR #37).

## 1. Preflight

```bash
git status --short          # note what is already dirty: don't restore unrelated work later
git worktree list           # worktrees inside the repo must be gitignored (.claude/worktrees is),
                            # or Nx fails with "duplicate project names"
```

If one of the four package.json files below is already modified, stop and ask:
the restore in step 3 would discard that change.

A run that failed in the jest globalSetup (e.g. its `nx run-many -t build`
broke) leaves verdaccio running on port 4873, and the next run then waits on
"Local registry started" forever. Check before starting, and kill a leftover:

```bash
ss -ltnp | grep 4873        # a verdaccio here and no e2e running: kill its pid
```

## 2. Run

```bash
npx nx e2e next-feature-e2e 2>&1 | tee tmp/e2e.log
```

- It takes 15 to 30 minutes: run it in the background (`run_in_background`)
  and wait for the completion notification, don't poll.
- `--skip-nx-cache` when the plugin or features changed but Nx might replay a
  cached pass.
- A single test: `npx nx e2e next-feature-e2e --testNamePattern='<name>'`
  (the suite shares one workspace, so earlier tests may be prerequisites).
- The shadcn tests hit the live registry: a failure there with no template
  change is usually upstream (see `.github/workflows/e2e-scheduled.yml`).

## 3. Restore the versions (always, also after a failure or interrupt)

```bash
git restore next-feature/package.json create-next-feature/package.json \
  features/client/package.json features/logging/package.json
git status --short          # must match the preflight state
grep -n '0.0.0-e2e' next-feature/package.json create-next-feature/package.json \
  features/client/package.json features/logging/package.json && echo "STILL DIRTY"
```

`dist/**/package.json` also carry `0.0.0-e2e`; `dist` is gitignored and the
next build overwrites it, so leave it.

## 4. Report

State passed/failed counts from the jest summary. On failure, quote the failing
test name and the first error, and say whether it looks like our change, the
live shadcn registry, or flakiness (re-run that test once before calling it
flaky). Never report a pass you didn't see.

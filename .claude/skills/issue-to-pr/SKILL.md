---
name: issue-to-pr
description: Take a next-feature GitHub issue from reading to an open pull request - branch naming, conventional commits (scope, breaking footer and co-author placement), the PR template, milestone and labels. Use when asked to implement, fix or start on an issue (#<n>), or to open a PR for work in this repo.
---

# issue-to-pr

## 1. Read the issue

```bash
gh issue view <n> --json title,body,labels,milestone,comments
```

The issue forms (`.github/ISSUE_TEMPLATE/{change,bug}.yml`) give you:

- **Commit type** (change form) or `fix` (bug form), and **Scope**: these
  become `type(scope):`.
- **Breaking?** / "Does the fix change generated output...": breaking only for
  published package APIs (`@next-feature/client`, `@next-feature/logging`) or
  generator options/behaviour people rely on. Template scaffolding meant to be
  replaced is not breaking; if the issue says breaking for scaffolding, raise
  it with the user.
- **Verification plan** checkboxes: that's the checklist to do (specs,
  regenerate features, `pnpm install`, build/lint, e2e).

## 2. Branch

From an up-to-date `main`: `<type>/<issue>-<slug>`, e.g. `fix/35-shadcn-base`,
`ci/64-scheduled-e2e`, `chore/65-repo-skills`.

```bash
git switch main && git pull --ff-only && git switch -c <type>/<n>-<slug>
```

Unrelated uncommitted changes stay out of the commit (stage paths explicitly,
never `git add -A` blindly).

## 3. Implement and verify

Follow CLAUDE.md. Typical checks, by what changed:

- generator code/templates: specs (`npx nx test next-feature`; on dynamic import
  or OOM errors, from `next-feature/`:
  `NODE_OPTIONS=--experimental-vm-modules npx jest --testTimeout=60000 -w 2`)
- `files/client`, `files/logging` or the feature generator: the
  `regen-features` skill
- dependencies: `pnpm install` (lockfile in sync, CI uses `--frozen-lockfile`)
- always: `npx nx run-many -t lint build -p <affected>` (lint fails on any
  warning)
- e2e (`e2e` skill) when the issue asks for it or generated apps change; then
  restore the four package.json versions
- keep CLAUDE.md and the READMEs accurate for changed behaviour

## 4. Commit

```
type(scope): subject in imperative, lower case, no period

Why the change, then what changed (wrap ~72). Bullets are fine.

Closes #<n>

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
```

- Scopes are the issue form's list (`client`, `feature`, `action`, `docker`,
  `ci`, `docs`, ...). Omit the scope for repo-wide `chore`/`ci` if none fits.
- `docs`, `chore`, `ci`, `test` don't appear in the changelog or bump the
  version; `feat` and `fix` bump the patch.
- Breaking (rare while 0.2.x: reserved for 0.3.0): `type(scope)!: subject`
  plus a `BREAKING CHANGE:` footer holding the migration. Nx reads that note to
  the end of the message, so end it with a `---------` line and put the
  co-author line after it:

  ```
  BREAKING CHANGE: ApiClient moved to @next-feature/client/server. Update
  imports in lib/config/client.ts.

  ---------
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  ```

- Before staging, check `git status` for `0.0.0-e2e` versions and stray
  `tmp/` or backup files.

## 5. Pull request

Push and open the PR only when the user asked for it.

```bash
git push -u origin HEAD
gh pr create --base main --title "<same as the commit subject>" \
  --body-file <file> --milestone "<issue's milestone>" [--label breaking]
```

Body follows `.github/pull_request_template.md`:

```
Closes #<n>

## Summary
## Commits
## Breaking changes      "None", or a migration table (reused in stable release notes)
## Verification          tick only what you actually ran; say what you didn't
## Release               milestone, and the workflow inputs (beta = auto + prerelease; graduate = patch)

🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

- Milestone: the issue's. Labels: `breaking` for breaking changes; issue labels
  (`bug`, `enhancement`) don't need repeating on the PR.
- Write `@name` only for real GitHub logins you mean to notify.
- After opening, report the PR URL and check CI (`gh pr checks <n> --watch`).

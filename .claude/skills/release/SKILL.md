---
name: release
description: Release next-feature, create-next-feature, @next-feature/client and @next-feature/logging through the GitHub Release workflow - a dry run first, review the resolved version and notes with the user, then the real run, then verify npm and the GitHub release. Use when asked to release, publish, cut a beta, or graduate a beta.
---

# release

Releases run only through `.github/workflows/release.yml` (npm trusted
publishing via OIDC; there is no npm token locally, never `npm publish` by
hand). All four packages share one version (`projectsRelationship: fixed`, tag
`v<version>`), derived from conventional commits since the last `v*` tag.

Publishing is outward-facing and can't be undone: get the user's explicit
go-ahead after the dry run, every time.

## 1. Preflight

```bash
git fetch --tags origin && git switch main && git pull --ff-only
prev=$(git describe --tags --abbrev=0 --match 'v*'); echo "$prev"
git log --oneline "$prev"..origin/main
gh run list --workflow=ci.yml --branch=main -L 1     # must be success
gh api repos/{owner}/{repo}/milestones --jq '.[]|"\(.number) \(.title) open=\(.open_issues)"'
```

- Open issues left in the milestone being released: ask before continuing.
- Commits containing `BREAKING CHANGE:` or `!:` bump the minor while 0.x. If
  that's unexpected, stop: an accidental breaking marker can't be undone after
  tagging. Scaffolding-only changes are not breaking.
- Before a stable release, the e2e should have passed on main (CI runs it on
  push; or the `e2e` skill locally).

## 2. Pick inputs

| Goal | specifier | prerelease |
|------|-----------|------------|
| stable from a stable tag (fix/feat -> patch, breaking -> minor) | `auto` | false |
| beta (from stable: commit-derived bump as `-beta.0`; from beta: next beta) | `auto` | true |
| graduate a beta (`0.2.0-beta.1` -> `0.2.0`) | `patch` | false |
| force a bump | `patch`/`minor`/`major` | false |

The workflow refuses `prerelease` with a forced specifier, and `auto` without
`prerelease` when the latest tag is a beta.

## 3. Dry run

```bash
gh workflow run release.yml -f specifier=auto -f prerelease=false -f dry-run=true
# the new run takes a few seconds to appear; check its createdAt is just now
id=$(gh run list --workflow=release.yml -L 1 --json databaseId --jq '.[0].databaseId')
gh run watch "$id" --exit-status
log=tmp/release-dry-run.log
gh run view "$id" --log | cut -f3- | sed 's/^[0-9T:.Z-]* //; s/\x1b\[[0-9;]*m//g' > "$log"
grep 'New version' "$log"                                  # 8 lines, one version
sed -n '/Previewing an entry in CHANGELOG.md/,/"dryRun" flag/p' "$log"   # changelog diff
```

(Foreground `sleep` may be blocked: run `gh run watch` in the background
instead and wait for its notification.)

The job summary has `### Release <version>`, the previous tag and the npm
dist-tag (`next` for prereleases, `latest` otherwise). Show the user: resolved
version, dist-tag and the rendered changelog (features/fixes, no
docs/chore/ci/test). Wait for their approval.

## 4. Real run

Same inputs with `-f dry-run=false`, then watch it to completion. If
versioning succeeded but publishing failed, retry with `-f publish-only=true`
(rebuilds and publishes the latest tag; a plain re-run creates no tag and
skips publishing).

## 5. Verify

```bash
v=<version>
git fetch --tags origin && git log -1 --format='%h %s' "v$v"   # chore(release): publish $v
for p in next-feature create-next-feature @next-feature/client @next-feature/logging; do
  echo "$p: $(npm view "$p@$v" version) $(npm view "$p" dist-tags --json | tr -d '\n ')"
done
gh release view "v$v" --json tagName,isPrerelease,url,body --jq '.tagName,.isPrerelease,.url'
```

All four at `$v`, dist-tag right, GitHub release present (prerelease flag
matches). npm can lag a minute after publish.

## 6. Notes

For a stable release that graduates a beta with breaking changes, the
generated notes only list commits since the last (beta) tag: add the
migration table(s) from the breaking PRs (`## Breaking changes` sections) to
the GitHub release with `gh release edit "v$v" --notes-file ...`, after
showing the user the text. Then `git pull` so local main has the release
commit, and close the milestone if it's complete (ask first).

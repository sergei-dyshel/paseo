# Fork

This repository is Sergei Dyshel's personal fork of [getpaseo/paseo](https://github.com/getpaseo/paseo). `origin` is the fork, `upstream` is getpaseo. This doc owns the branch shape, the rebase procedure, and the "Fork changes" section of `README.md`. The README itself says nothing about being a fork; that is for agents and contributors, who read this doc and `CLAUDE.md`.

## Branch shape

`main` is the latest upstream stable release tag plus a stack of fork commits. It is rebased onto each new release, never merged, so `git log vX.Y.Z..main` is always exactly the fork. After a rebase, `origin/main` is force-pushed.

Fork commits are one of two kinds:

- **Own** — authored here.
- **Cherry-picked** — taken from `upstream/main` or an open upstream PR ahead of a release. Always `git cherry-pick -x` so the message records the source SHA; that line is how the README bullet finds its PR link, and the link is how the next rebase finds what to drop (step 3).

Commits that only touch docs, tests, formatting, or refactors are fine on the stack but do not get a README bullet.

## Rebasing onto a new release

The base tag is not written down anywhere; it changes with every rebase, and a copy would drift. Read it from git: `git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-*' main`. Fork commits are never tagged, so the nearest stable tag reachable from `main` is the base.

1. `git fetch upstream --tags`.
2. Pick the new base: `git tag --sort=-creatordate | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | head -1`. Stable tags only; betas are not a base.
3. `git rebase -i --onto vNEW vOLD main`, marking `drop` each cherry-pick the new base already contains. Git drops one by itself only when upstream committed the identical patch. Upstream squash-merges PRs, so a cherry-picked SHA never reaches its history, and a squash that differs from the PR commit at all leaves a different patch, which `git cherry` reports as `+`. Find them by the PR links under **Cherry-picked from upstream**. This prints each PR that vNEW contains:

   ```bash
   sed -n '/^### Cherry-picked from upstream/,/fork-changes:end/p' README.md | grep -o 'pull/[0-9]*' | cut -d/ -f2 |
     while read -r pr; do
       oid=$(gh pr view "$pr" --repo getpaseo/paseo --json mergeCommit --jq .mergeCommit.oid)
       git merge-base --is-ancestor "$oid" vNEW 2>/dev/null && echo "#$pr is in vNEW"
     done
   ```

4. Resolve conflicts and finish each pick with `git rebase --continue`, setting `GIT_EDITOR=true` where no editor can open. A resolved pick committed with `git commit --no-edit` or `git commit -F` keeps git's `# Conflicts:` block in its message. If `package-lock.json` changed, run `npm install`; the first install after a `patches/` change can fail, see [docs/development.md](development.md).

   Then check every commit, not only the tip: the pre-commit hook does not run on the commits a rebase picks. Run `git rebase -x '<checks>' vNEW`, where `<checks>` first runs the build that refreshes the workspace declarations the typecheck reads (the rule on building workspace packages in [CLAUDE.md](../CLAUDE.md) names it), then every check `lefthook.yml` runs before a commit, over the whole tree instead of the staged files. This takes about a minute per commit and rebuilds `packages/*/dist` at each one. Ask first if `lsof -a -d cwd -p "$(lsof -t -iTCP:6767 -sTCP:LISTEN)"` prints a directory in this checkout: the main daemon then runs from that `dist`.

   Then run the tests that cover the fork's code, with output to a file:

   ```bash
   (cd packages/app && npx vitest related --run $(git diff --relative --name-only --diff-filter=d vNEW main -- src | grep -v -E '\.test\.tsx?$|/i18n/resources/')) > /tmp/fork-app-tests.txt 2>&1
   (cd packages/server && npx vitest run $(git diff --relative --name-only --diff-filter=d vNEW main -- src | grep '\.test\.ts$' | grep -v '\.e2e\.test\.ts$')) > /tmp/fork-server-tests.txt 2>&1
   ```

   The server line runs only the fork's own test files: `vitest related` on a single server file ran for over ten minutes. The fork has no CI: GitHub Actions has never run on `origin`. These two runs are the whole test pass for a rebase, and the full-suite ban in [CLAUDE.md](../CLAUDE.md) still holds.

5. Remove README bullets whose commits were dropped. A cherry-pick that upstream released leaves the list; it is upstream now.
6. `git push --force-with-lease origin main`.

## The "Fork changes" section

A `## Fork changes` heading between `<!-- fork-changes:start -->` and `<!-- fork-changes:end -->`, placed after the README's HTML preamble (logo, badges, hero images) and before upstream's first paragraph. Nothing of upstream's lives inside the markers, so a rebase conflicts there only when upstream edits the lines on either side.

Three `###` groups, in this order:

| Group                           | What goes in it                                                                                                                                         |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Features**                    | Behaviour a user of the app, daemon, or CLI sees.                                                                                                       |
| **Development**                 | What a contributor runs: npm scripts, build variants, tooling and typecheck changes.                                                                    |
| **Cherry-picked from upstream** | Every cherry-pick, whichever kind it is. Listed separately because these leave the list once the base release includes them; the other two groups stay. |

- Leave out the heading of a group that has no bullets.
- One bullet per change. Commits with the same purpose share one bullet; two-way title sync is two commits and one bullet.
- Write what the user sees, not the mechanism. "Double-click a tab to rename it", not "add `isDoubleClickPress` helper".
- One line each. Name the command, menu item, or label the user will look for, in backticks or quotes.
- Cherry-picked bullets end with a link to the upstream PR. Find it from the `(cherry picked from commit …)` line: `gh pr list --repo getpaseo/paseo --search <sha> --state all`.
- No upstream version numbers, dates, commit hashes, or author names. The version changes with every rebase and would be wrong within weeks.
- No prose about the fork, its maintenance, or this doc. The README is for people using the software.

Update the section in the same commit as the change it describes. A feature commit without its bullet is incomplete, the same way a feature commit without its test is.

Verify before a rebase or a push with `git log --oneline $(git describe --tags --abbrev=0 --match 'v[0-9]*' --exclude '*-*' main)..main`. Every `feat` or behaviour-changing `fix` has a bullet; every bullet has a commit.

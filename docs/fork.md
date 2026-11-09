# Fork

This repository is Sergei Dyshel's personal fork of [getpaseo/paseo](https://github.com/getpaseo/paseo). `origin` is the fork, `upstream` is getpaseo. This doc owns the branch shape, the rebase procedure, the "Fork changes" section of `README.md`, and which fork changes could ship as plugins. The README itself says nothing about being a fork; that is for agents and contributors, who read this doc and `CLAUDE.md`.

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

5. Remove README bullets whose commits were dropped, and their rows in [Fork changes as plugins](#fork-changes-as-plugins). A cherry-pick that upstream released leaves the list; it is upstream now.
6. Check the qcfg plugin before the push: it runs on this fork and reads the app's page structure, which no typecheck here covers. Its checkout is `../paseo-qcfg`, next to this one, and in VS Code it is also a folder of the VS Code workspace. Read its [AGENTS.md](https://github.com/sergei-dyshel/paseo-qcfg/blob/main/AGENTS.md) there and follow its `Check a new Paseo release`. Until the push, `origin/main` is the old `main`: pass it as `<old>` and the rebased `main` as `<new>`. Fix what breaks in the plugin's repository.
7. `git push --force-with-lease origin main`.
8. Compare the new base's plugin API with `Missing plugin API, ranked by changes unblocked` in [Fork changes as plugins](#fork-changes-as-plugins): diff `packages/plugin/src` between `vOLD` and `vNEW`. Report each API the base added that the list names, with the fork change it could turn into a plugin.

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

## Fork changes as plugins

The table rates how much of each fork change a Paseo plugin could deliver instead of a fork commit, and the list after it ranks the plugin API the rest are missing. The plugin API is documented in [public-docs/plugins/reference.md](../public-docs/plugins/reference.md), and the SDK that plugins receive in [public-docs/sdk/reference.md](../public-docs/sdk/reference.md). The verdicts come from reading the code of `v0.18.2`. No plugin was built or run.

### Rubric

- **Full**: a documented plugin API delivers what the README bullet describes
- **Partial**: a documented plugin API delivers part of it, on the same surface
- **Workaround**: a documented plugin API reaches the outcome with a side effect the fork change does not have, such as a second notification beside the built-in one
- **No**: no documented plugin API reaches the surface the change affects

A stand-in on another surface does not count, such as a composer pill for a tab title. Neither does a route outside the documented API, such as a second daemon client.

### Verdict per change

| Change                                                                               | Plugin?    | What a plugin can do                                                                                                                                                                                                                                                  | Missing API                                                                                                                                                |
| ------------------------------------------------------------------------------------ | ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/rename` in Claude renames the tab                                                  | No         | The plugin's server entry can find the rename in the transcript that `runtimeInfo.sessionId` names. Nothing applies it to the agent title.                                                                                                                            | A title setter on `PaseoAgentHandle`                                                                                                                       |
| Renaming the tab renames the Claude session                                          | Partial    | Watch renames with `agents.list({ subscribe: {} })` and append a `custom-title` record to the transcript. That works only while no Claude process has the session open, and a plugin cannot tell whether one has.                                                     | Title control in the Claude adapter and a flag for an open Claude process, a before-hook on agent updates, a title-changed event that covers closed agents |
| Resuming or importing a Claude session adopts the terminal's mode, model, and effort | Partial    | The plugin's server entry reads the values from the transcript, and its client entry applies them with `setMode`, `setModel`, and `setThinking` from `client.composers({ agentId })`. That happens after Paseo's own open, and only while an app client is connected. | Mode, model, and thinking setters on `PaseoAgentHandle`, or a resume and import hook that edits the configuration                                          |
| "(have BG tasks)" on a finished notification                                         | Workaround | Send its own notification from `agent.turn.after` with `server.notifications.send()`. The built-in notification still arrives beside it, without the suffix.                                                                                                          | A hook on the built-in notification's text                                                                                                                 |
| Notifications name the project, workspace, and tab                                   | Workaround | Compose that text in its own notification. The built-in one still arrives, and a plugin notification has no subtitle or replacement id.                                                                                                                               | A hook on the built-in notification's text, and subtitle and replacement-id fields                                                                         |
| Notifications show the project icon                                                  | No         | Nothing. A plugin notification has no icon.                                                                                                                                                                                                                           | An icon field on notifications                                                                                                                             |
| Notifications clear when a window regains focus                                      | No         | Nothing. The notifications live in the Electron main process.                                                                                                                                                                                                         | A dismiss call on the desktop bridge                                                                                                                       |
| Notifications fire only while no window is focused                                   | No         | Nothing reaches the `appVisible` heartbeat that gates notifications.                                                                                                                                                                                                  | A presence signal for the `appVisible` heartbeat                                                                                                           |
| Double-click a tab to rename it                                                      | No         | Nothing on the tab strip.                                                                                                                                                                                                                                             | A tab-strip contribution, a title setter on `PaseoAgentHandle`, and terminal rename on the SDK                                                             |
| Double-click a sidebar workspace to rename it                                        | Workaround | Replace the whole workspace list with an `addSidebarView` view that handles the double-click.                                                                                                                                                                         | A gesture or menu contribution on the built-in rows, and an opener for the host's rename dialog                                                            |
| "Use active tab name"                                                                | Partial    | A Command Center item that renames the active workspace after its focused agent tab. It cannot go in the workspace menus, or reach another workspace or a terminal tab.                                                                                               | A workspace menu item, the focused tab of every workspace, and the terminal title on the SDK                                                               |
| A new workspace takes its first agent tab's name, and shared names rename together   | Partial    | `agent.open.before` with reason `create` carries the agent title and the workspace id, so a plugin can set the workspace title. Upstream's generated title overwrites it on implicit creation, and nothing renames an agent.                                          | A title setter on `PaseoAgentHandle`, a title-changed event, a title-generation switch, and a hook on implicit workspace creation                          |
| "Import session" puts the session in a workspace of its own                          | No         | Nothing. The SDK cannot import a session or list recent ones.                                                                                                                                                                                                         | Session import and recent-session listing on the SDK                                                                                                       |
| Sidebar workspace titles take their status dot's color                               | Workaround | Replace the workspace list with an `addSidebarView` view. The plugin theme has no status-dot colors.                                                                                                                                                                  | Title styling on the built-in rows                                                                                                                         |

Plugins do not apply to the Development entries or to commits without a README bullet.

### Missing plugin API, ranked by changes unblocked

Ranked by the number of table rows that name each item.

1. **Notification seams**, in five rows: a hook on the built-in notification's text; subtitle, icon, and replacement-id fields; a dismiss call on the desktop bridge; and a presence signal for the `appVisible` heartbeat. `server.notifications.send()` exists, but its `key` only drops duplicates.
2. **Sidebar and tab seams**, in four rows: a workspace menu item, a gesture or menu contribution and title styling on the built-in rows, a tab-strip contribution, and an opener for the host's rename dialogs. Plugins have `addSidebarView`, which replaces the whole workspace list, and display-only row badges.
3. **A title setter on `PaseoAgentHandle`**, in three rows. The daemon client has `updateAgent`, but `createPaseoApi` does not expose it. Only `PaseoWorkspaceHandle.setTitle` changes a title.
4. **Agent lifecycle hooks and events**, in three rows: a before-hook on agent updates, a title-changed event that covers closed agents, and a resume and import hook that edits the configuration. The catalog in `packages/plugin/src/server/lifecycle.ts` has none of them.
5. **Terminal parity on the SDK**, in two rows. `PaseoTerminal` has no title, and the SDK cannot rename a terminal.
6. **A way to extend the built-in Claude adapter**, in one row: title control for the Claude session, and a flag for an open Claude process. A plugin provider cannot register the `claude` id.
7. **Mode, model, and thinking setters on `PaseoAgentHandle`**, in one row. Only client composers have them, and those need a connected app client. The handle's `setOptions` changes provider options such as fast mode.
8. **The focused tab of every workspace**, terminal tabs included, in one row.
9. **Workspace title seams**, in one row: a title-generation switch separate from commit and PR generation, and a hook on implicit workspace creation.
10. **Session import and recent-session listing on the SDK**, in one row.
11. **In no row**, but in the way of the plugin routes above: `paseo` on `PluginServerContext`; `disabled` and `visible` on Command Center items; and the `runtimeInfo`, `pendingPermissions`, and `persistence` fields that the client `useAgent` snapshot leaves out. Only hook and handler contexts carry `paseo`, so a server-only plugin cannot subscribe to anything before its first hook or RPC runs.

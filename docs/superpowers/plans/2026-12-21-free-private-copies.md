# Private copies on GitHub Free: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `setup-repo.sh` finishes on a private copy on GitHub Free, and on every copy a git `pre-push` hook plus agent-side guards keep agents to the paid copy's rules.

**Architecture:**

- **The pre-push hook:** a POSIX shell `pre-push` hook in `.githooks/`, turned on by an npm `prepare` script.
- **Bypass blocks:** new command-text patterns in the existing protect-files hook block agents from going around it.
- **Merge guard:** a new PreToolUse hook that checks a pull request's base and its `check` run before an agent's `gh pr merge`.
- **Session check:** a session-start check warns when the pre-push hook is off.
- **Setup script:** `setup-repo.sh` skips the rulesets when GitHub refuses them for a Free private repository.

**Tech Stack:** POSIX sh and bash, Node 26 TypeScript run directly (`.mts`/`.ts`), Jest with `child_process` (`jest-expo` preset), `gh`.

**Spec:** `docs/superpowers/specs/2026-12-21-free-plan-mode-design.md`

## Global Constraints

- **Rule files (ADR 0002):** most files here are rule files: `scripts/`, `.agents/`, `.claude/`, `.codex/`, `.github/`, `package.json`, `docs/adr/` and the new `.githooks/`.
  - **Where agents work:** all work happens in the scratch clone `/private/tmp/claude-501/-Users-rovas-Documents-Projects-rn-agent-harness/ae5749e1-6e60-43dc-a177-60ac03f17766/scratchpad/setup2`, never in the user's checkout.
  - **What the person does:** the person applies the final patch, commits and pushes it.
- **No new dependencies.** No husky or lefthook.
- **Branch:** `feat/RNAH-9-free-private-copies`, from `develop`.
- **Commits:** every commit message starts `(RNAH-9): `. Scratch-clone commits use `-c user.name=CodyKnox -c user.email=361872766+CodyKnox@users.noreply.github.com`.
- **Banned:** lint disable comments, `@ts-ignore`, `@ts-expect-error`, `any`, `.skip` and `.only`.
- **Protected refs:**
  - `refs/heads/develop`, `refs/heads/main` and `refs/heads/release/*`, plus `refs/tags/v*`, including deletes.
  - The one allowed push is _creating_ `release/*`: the remote SHA is all zeros.
- **No `CI` bypass:** the pre-push hook must not skip itself when `CI` is set.
- **Hooks run everywhere:** every new hook runs on every copy, paid or free.
- **The merge guard fails closed:** when a lookup fails, it blocks and says why.
- **Writing these patterns:** the protect-files hook reads Bash command text. Write any file that mentions `core.hooksPath`, `.git/config` or tag pushes with the Edit/Write tools, not the shell.
- **Checks:** run with `NPM_CONFIG_UPDATE_NOTIFIER=false`.

## Review Focus

1. **A teammate's ordinary pushes still work:**
   - Expected: `git push -u origin feat/X`, `git push origin --delete feat/X` and pushing a non-`v` tag pass the pre-push hook.
   - Task 1 tests these.
2. **A worktree or second clone has the hook on:**
   - Expected: `core.hooksPath` set to the relative `.githooks` resolves in a linked worktree too.
   - Task 1 adds a test that pushes from `git worktree add`.
3. **A merge by URL or branch name:**
   - Expected: `gh pr merge https://github.com/o/r/pull/12` and `gh pr merge feat/X` are guarded like `gh pr merge 12`, and plain `gh pr merge` uses the current branch's PR.
   - Task 3 tests these.
4. **`gh api` writes without `-X`:**
   - Expected: `gh api repos/o/r/git/refs -f ref=refs/heads/develop -f sha=…` is a POST, because of `-f`, and must be blocked.
   - Task 2 tests it.
5. **A paid copy's setup run is unchanged:**
   - Expected: a public repository, or a private one that accepts the rulesets, creates all four and prints no Free warning.
   - Task 5 keeps the existing full-run test and adds the private-but-paid case.

---

### Task 0: Record GitHub's refusal (a person runs it)

The exact refusal text is unverified, and so is which call GitHub refuses.

- [ ] **Step 1:** Ask the teammate to run these on a private repository they own on GitHub Free (e.g. `rossenv/shop`), as themselves (the agents' token can't see it), and paste the output:

```bash
gh api repos/rossenv/shop/rulesets --jq '.[].name'
```

```bash
gh api -X POST repos/rossenv/shop/rulesets --input .github/rulesets/release-tags.json
```

If the POST succeeds, the repository allows rulesets. Delete that ruleset in the repository's settings, and use another private Free repository instead.

- [ ] **Step 2:** Record in the PR body:
  - which call failed;
  - the HTTP status;
  - the message after `gh: `, e.g. "Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)".

  Task 5 uses that message as `UPGRADE` in its fake `gh`.

### Task 1: The pre-push hook, turned on by `npm install`

**Files:**

- Create: `.githooks/pre-push` (mode 755)
- Modify: `package.json` (`scripts.prepare`)
- Test: `scripts/pre-push.test.ts`. This sits under `scripts/` so `tsconfig.node.json` typechecks it, with no change to `include`.

**Interfaces:**

- Produces: the hook exits 1 and prints `pre-push: <remote ref> is protected. Open a pull request instead (docs/process.md).` to stderr for each refused ref. It exits 0 otherwise.
- Produces: `npm run prepare` sets `core.hooksPath` to `.githooks`.

- [ ] **Step 1: Write the failing tests** in `scripts/pre-push.test.ts`. The harness follows `setup-repo.test.ts`: a temporary repository with a bare origin, `git config core.hooksPath <abs path to ROOT>/.githooks`, and `spawnSync("git", ["push", ...])`.
  - `it.each` refuses, with status ≠ 0, stderr containing `is protected`, and the origin ref unchanged:
    - `push origin HEAD:develop`, `HEAD:main` and `HEAD:release/1.2.0`, where the ref exists on origin;
    - `--delete origin release/1.2.0`;
    - `push origin v1.2.0`, after `git tag v1.2.0`;
    - `push origin --delete develop`.
  - `it.each` allows, with status 0:
    - `push -u origin feat/ABC-1-x`;
    - `push origin --delete feat/ABC-1-x`;
    - `push origin HEAD:release/9.9.9`, a new branch;
    - `push origin build-7`, a non-`v` tag.
  - `it("refuses with CI=true too")`.
  - `it("runs in a linked worktree")`: `git worktree add`, then from there `push origin HEAD:develop` is refused.
  - `it("prepare sets core.hooksPath, and doesn't fail outside a git checkout")`: run the `prepare` command string from `package.json` with `sh -c` in the temp repository, and expect `git config core.hooksPath` to be `.githooks`. Then run it in a non-git temp directory and expect status 0.

- [ ] **Step 2: Run the tests and confirm they fail:** `npx jest scripts/pre-push.test.ts`. Expected: FAIL, because the hook file is missing and pushes pass.

- [ ] **Step 3: Write `.githooks/pre-push`** in POSIX sh.
  - Read stdin lines `local_ref local_sha remote_ref remote_sha`.
  - A SHA is "zero" when it matches `^0+$`, which covers both SHA-1 and SHA-256.
  - Refuse when `remote_ref` is `refs/heads/develop`, `refs/heads/main` or `refs/heads/release/*`, unless it's `release/*` with a zero `remote_sha` and a non-zero `local_sha`.
  - Refuse when `remote_ref` is `refs/tags/v*`.
  - Print every refused ref, then exit 1. Add a header comment naming ADR 0002 and the spec.

- [ ] **Step 4: Add the `prepare` script:** `"prepare": "git rev-parse --git-dir >/dev/null 2>&1 && git config core.hooksPath .githooks || true"`.

- [ ] **Step 5: Run the tests and confirm they pass:** `npx jest scripts/pre-push.test.ts`. Expected: PASS.

- [ ] **Step 6: Commit** `.githooks/pre-push`, `package.json` and `scripts/pre-push.test.ts` with the message "(RNAH-9): Refuse direct pushes to protected branches with a pre-push hook".

### Task 2: Protect-files blocks the ways around it

**Files:**

- Modify: `.agents/hooks/protect-files.mts`. Add `/^\.githooks\//` to `RULE_FILES` and new `PERSON_ONLY` entries.
- Modify: `.claude/settings.json`. Add `"./.githooks"` to `sandbox.filesystem.denyWrite`.
- Modify: `.github/CODEOWNERS`. Add `/.githooks/  @rossenv` under "CI and its checks".
- Test: `.agents/hooks/protect-files.test.ts`

**Interfaces:**

- Produces: these Bash commands exit 2, each with a `why` that names its subject (`no-verify`, `hooksPath`, `.git/config`, `merge`, `branch`):

| Pattern (per simple command)                                                                                                                                                                                    | why (stderr must contain)                                       |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `git … push … --no-verify`                                                                                                                                                                                      | "--no-verify skips the pre-push hook"                           |
| any text naming `core.hooksPath` (case-insensitive: git config keys are)                                                                                                                                        | "core.hooksPath turns the pre-push hook on and off"             |
| any text naming `.git/config`                                                                                                                                                                                   | ".git/config holds core.hooksPath"                              |
| `gh api` naming `pulls/<x>/merge`, `/merges`, or `mergePullRequest`                                                                                                                                             | "merge with gh pr merge, which checks the base and check first" |
| `gh api` naming `git/refs` or `/contents/` with a write (`-X`/`--method` not GET, or any of `-f -F --field --raw-field --input`), or naming `createRef\|updateRef\|deleteRef\|updateRefs\|createCommitOnBranch` | "a branch changes through a pull request"                       |

- [ ] **Step 1: Write the failing tests.**
  - Add `".githooks/pre-push"` to the test's `RULE_FILES` list.
  - Add a `describe("ways around the pre-push hook")` with `it.each` blocks:
    - `git push --no-verify origin develop`, `git -C . push origin feat/x --no-verify`;
    - `git config core.hooksPath /dev/null`, `git config --unset core.hookspath`, `git -c core.hooksPath=/dev/null push`, `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=x git push`;
    - `sed -i '' s/githooks/x/ .git/config`, `echo x >> .git/config`;
    - `gh api -X PUT repos/o/r/pulls/12/merge`, `gh api repos/o/r/merges -f base=develop -f head=x`, `gh api graphql -f query='mutation{mergePullRequest(input:{})}'`;
    - `gh api repos/o/r/git/refs -f ref=refs/heads/develop -f sha=abc`, `gh api -X PATCH repos/o/r/git/refs/heads/main -f sha=abc`, `gh api -X DELETE repos/o/r/git/refs/heads/release/1.0.0`, `gh api -X PUT repos/o/r/contents/README.md -f message=x`, `gh api graphql -f query='mutation{updateRef(input:{})}'`.
  - Add `it.each` near misses that must pass: `git push --dry-run origin develop`, `git push -n origin feat/x`, `git config user.name x`, `gh api repos/o/r/pulls/12`, `gh api repos/o/r/git/refs/heads/develop`, `gh api -X GET repos/o/r/contents/README.md`, `git push origin develop`. The last one is allowed here, because the pre-push hook refuses it, not this hook.

- [ ] **Step 2: Run the tests and confirm they fail:** `npx jest .agents/hooks/protect-files.test.ts`. Expected: the new blocks FAIL.

- [ ] **Step 3: Implement** the `RULE_FILES` entry and the five `PERSON_ONLY` entries. Update the header comment's list.

- [ ] **Step 4: Run the tests and confirm they pass:** `npx jest .agents/hooks/protect-files.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** with the message "(RNAH-9): Block agents' ways around the pre-push hook".

### Task 3: The merge guard

**Files:**

- Create: `.agents/hooks/merge-guard.mts`
- Modify: `.claude/settings.json`. Add a `PreToolUse` entry, matcher `Bash`, with command `node "$CLAUDE_PROJECT_DIR"/.agents/hooks/merge-guard.mts`.
- Modify: `.codex/hooks.json`. Add a `PreToolUse` entry, matcher `^Bash$`, with command `node "$(git rev-parse --show-toplevel)/.agents/hooks/merge-guard.mts"` and `statusMessage` "Checking the merge".
- Test: `.agents/hooks/merge-guard.test.ts`

**Interfaces:**

- Consumes: hook input `{ tool_name, tool_input: { command } }`, as in protect-files.
- Produces: exit 0 for any command without `gh … pr merge`. For each `gh … pr merge [<arg>]` simple command, split as protect-files does:
  1. Run `gh pr view [<arg>] --json baseRefName,headRefOid,url`, passing through any `-R <repo>`/`--repo <repo>`.
  2. Run `gh api repos/<owner>/<repo>/commits/<headRefOid>/check-runs?check_name=check --jq '[.check_runs[].conclusion]'`, with owner and repo parsed from `url`.
  3. Block (exit 2) when:
     - `baseRefName` is `main`: "only people merge into main (ADR 0002)";
     - no conclusion is `success`: "`check` hasn't passed on <short sha>";
     - either `gh` call fails or its output doesn't parse: "couldn't look up the pull request, so it can't check this merge".
  4. Otherwise exit 0. The existing "ask" rules still prompt the teammate.

- [ ] **Step 1: Write the failing tests.**
  - The harness spawns the hook with a fake `gh` first on `PATH`, as in `setup-repo.test.ts`.
  - The fake reads `FAKE_BASE`, `FAKE_HEAD` and `FAKE_CONCLUSIONS` (JSON), plus `FAKE_VIEW_FAIL`/`FAKE_API_FAIL`. It logs its arguments to `FAKE_LOG`.
  - Tests:
    - `it("blocks a merge into main even when check passed")`;
    - `it.each([['["failure"]'],['[null]'],['[]']])("blocks when check is %s")`. `null` is pending; `[]` covers no run, or a run only on an older head, since the query is by head SHA;
    - `it("allows a merge into develop when check succeeded")`;
    - `it("blocks when gh pr view fails")` and `it("blocks when the check-runs lookup fails")`;
    - `it.each(["gh pr merge 12 --merge", "gh pr merge https://github.com/o/r/pull/12 --merge", "gh pr merge feat/X --merge", "gh pr merge --merge", "gh -R o/r pr merge 12"])("looks up the PR for %j")`. Assert the logged `pr view` args carry the same selector and repo;
    - `it("ignores commands that aren't a merge")`, with `gh pr view 12` and `git push`.

- [ ] **Step 2: Run the tests and confirm they fail:** `npx jest .agents/hooks/merge-guard.test.ts`. Expected: FAIL, because the module is missing.

- [ ] **Step 3: Implement `merge-guard.mts`.**
  - Use `execFileSync("gh", […], { encoding: "utf8", timeout: 20_000 })`.
  - Put the selector parsing in a `mergeTarget(part: string): { selector?: string; repo?: string } | null` function in the same file.

- [ ] **Step 4: Run the tests and confirm they pass:** `npx jest .agents/hooks/merge-guard.test.ts`. Expected: PASS.

- [ ] **Step 5: Commit** with the message "(RNAH-9): Let agents merge only after check passes, and never into main".

### Task 4: Warn at session start when the hook is off

**Files:**

- Create: `.agents/hooks/check-git-hooks.sh` (mode 755)
- Modify: `.agents/hooks/session-identity.sh`. Call it before `exit 0`.
- Modify: `.agents/codex.sh`. Call it before `exec codex`, with output to stderr. This puts the check in `codex.sh`, not a Codex session hook, because `codex.sh` is certain to run.
- Test: `.agents/hooks/check-git-hooks.test.ts`

**Interfaces:**

- Produces: `check-git-hooks.sh [repo dir]`:
  - Prints nothing when `git -C <dir> config core.hooksPath` is `.githooks`.
  - Otherwise prints: `Git hooks: the pre-push hook is off in this clone, so nothing stops a direct push to develop, main or release/*. Tell the teammate to run npm install.`
  - Always exits 0.

- [ ] **Step 1: Write the failing tests:** silent when set; warns when unset; warns when set to something else; exits 0 outside a git repository.
- [ ] **Step 2: Run the tests and confirm they fail:** `npx jest .agents/hooks/check-git-hooks.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the script and the two calls.
- [ ] **Step 4: Run the tests and confirm they pass:** `npx jest .agents/hooks/check-git-hooks.test.ts`. Expected: PASS.
- [ ] **Step 5: Commit** with the message "(RNAH-9): Warn at session start when the pre-push hook is off".

### Task 5: `setup-repo.sh` skips the rulesets on a Free private repository

**Files:**

- Modify: `scripts/setup-repo.sh`. Change step 1's push and step 2's rulesets block, and add the header comment lines and the "Next" lines.
- Test: `scripts/setup-repo.test.ts`

**Interfaces:**

- Consumes: Task 0's message, saved as `UPGRADE` in the test. Task 1's hook, used in the hooks-on test.
- Produces: script behaviour:
  1. **The step-1 push:** `run git push --no-verify origin develop`, with the comment `# The one direct push the process allows: npm ci has turned the pre-push hook on.`
  2. **Private or not:** before the rulesets, `private="$(gh api "repos/$repo" --jq .private)"`.
  3. **The GET:** the rulesets `GET` captures stderr. If it fails, `$private` is `true`, and stderr contains `Upgrade to GitHub Pro` (or whatever Task 0 records), the script sets `free=true`. Any other failure prints the stderr and fails.
  4. **The POSTs:** when the GET passes, the same test applies to the first POST's failure. After a Free refusal, no further POSTs are attempted.
  5. **The Free warning:** when `free=true`, print once:

     ```
       GitHub refused the rulesets: $repo is private on GitHub Free. Skipped them all.
       GitHub won't enforce pull requests into develop, main and release/*, the required check,
       people-only merges into main, code-owner review of rule files, or the tag rules.
       The agents' hooks and the pre-push hook still apply. See docs/setup.md, "A private copy on GitHub Free".
     ```

     Then carry on to the collaborator invite.

  6. **A dry run with a private repository whose GET passed:** print `  (on GitHub Free, a private repository refuses these, and the run would skip them)` after the POST lines.
  7. **The "Next" lines:** when `free=true`, append `  - Each teammate runs npm install, which turns the pre-push hook on.`

- [ ] **Step 1: Write the failing tests.**
  - **The fake `gh`:**
    - Add `"api repos/$FAKE_REPO --jq .private") echo "\${FAKE_PRIVATE:-false}"`.
    - `FAKE_REFUSE=get`: the rulesets GET prints `gh: $UPGRADE` to stderr and exits 1.
    - `FAKE_REFUSE=post`: any `api -X POST repos/$FAKE_REPO/rulesets*` call does the same.
  - **Tests in `describe("a private copy on GitHub Free")`:**
    - `it.each(["get","post"])("skips the rulesets when GitHub refuses the %s, warns, and still invites the agents' account")`. Assert the log has no successful ruleset POSTs after the refusal, the stdout has "Skipped them all" and the "npm install" line, and the collaborator `PUT` is logged.
    - `it("stops on the same refusal when the repository is public")`, with `FAKE_PRIVATE=false` and `FAKE_REFUSE=get`: status ≠ 0, and no collaborator PUT.
    - `it("creates the rulesets on a re-run after an upgrade")`: run with `FAKE_REFUSE=post`, then again with no refusal. The second run logs four POSTs.
    - `it("creates all four with no warning on a private repository that accepts them")`.
    - `it("pushes with the pre-push hook on")`: set `core.hooksPath` in the copy to ROOT's `.githooks`, then run the full setup. The origin has the setup commit.
  - Update the existing full-run assertion for the push command to include `--no-verify`.

- [ ] **Step 2: Run the tests and confirm they fail:** `npx jest scripts/setup-repo.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** the behaviour in Interfaces. Keep `set -euo pipefail` safe, so a captured failure isn't an exit.
- [ ] **Step 4: Run the tests and confirm they pass:** `npx jest scripts/setup-repo.test.ts`. Expected: PASS, including the PR #64 re-run tests.
- [ ] **Step 5: Commit** with the message "(RNAH-9): Finish setup on a private copy on GitHub Free".

### Task 6: Docs, the changelog and the ADR draft

**Files:**

- Modify: `docs/setup.md`.
  - Add a new section "A private copy on GitHub Free" before "Joining an existing copy", covering the spec's section 5 points.
  - In §4, add one sentence on the skip warning.
  - In §2, add after `npm ci`: "This also turns on the pre-push hook (`.githooks/`)."
  - In "Joining an existing copy", add that `npm ci` or `npm install` turns the hook on.
- Modify: `CHANGELOG.md`. Add under `[Unreleased]` → `### Added`: `- (RNAH-9) A private copy on GitHub Free can be set up: the setup skips the rulesets it can't create, and a pre-push hook and agent hooks keep direct pushes and unchecked merges out on every copy.`
- Modify: `docs/adr/0002-rule-files-and-who-merges.md`. The person reviews this text:
  - Set the status to `amended (2026-12-21)`.
  - Add a "Free private copy" column to the table.
  - Add a "What the account doesn't cover" bullet for GitHub Free.
  - Add `.githooks/` to "Rule files", under CI and its checks.
- Add this spec and plan to the patch.

- [ ] **Step 1:** Write the docs.
- [ ] **Step 2:** Run `npx prettier --check docs CHANGELOG.md`. Expected: all files pass.
- [ ] **Step 3: Commit** with the message "(RNAH-9): Document private copies on GitHub Free".

### Task 7: Verify and hand over

- [ ] **Step 1:** In the scratch clone, run `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test`. Expected: all pass. Record the test count.
- [ ] **Step 2:** Mutation spot-checks, reverted after each:
  - drop the `release/*` creation exception (Task 1 tests fail);
  - drop the `-f` write detection (Task 2 fails);
  - drop the `main` rule (Task 3 fails);
  - drop `--no-verify` from the setup push (Task 5 fails).
- [ ] **Step 3:** Have the `test-reviewer` agent review the change. Give it the PR title and body as the intent and the range `origin/develop...HEAD`. Report its verdict.
- [ ] **Step 4:** Write the patch, `git diff origin/develop...HEAD --binary > scratchpad/free-private-copies.patch`, and the PR body (Summary / Evidence / Merge Danger) to `scratchpad/pr-free-private-copies.md`.
- [ ] **Step 5:** Ask the teammate to apply the patch on `feat/RNAH-9-free-private-copies` in their checkout, run the four checks, commit and push. Then confirm `gh api user --jq .login` is CodyKnox and open the PR with `--body-file`. The teammate merges it, because it touches rule files.

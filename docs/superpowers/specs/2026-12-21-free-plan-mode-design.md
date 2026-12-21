# Private copies on GitHub Free: design

Status: draft, 2026-12-21. Ticket: RNAH-9 (step 25 of `docs/build-plan.md`).

## Intent

Teams copy this template for new apps. Some teams won't pay for GitHub Pro or Team but want a private repository. Today `scripts/setup-repo.sh` dies on such a copy: GitHub refuses rulesets in a private repository on the Free plan, and the script stops before it invites the agents' account. The copy is left half set up.

We want such a team to get a working copy whose agents follow the same rules as on a paid copy, and whose people know exactly what GitHub no longer enforces for them.

## Goals

1. `setup-repo.sh` finishes on a private copy on GitHub Free. It says which rulesets it skipped and what that leaves unenforced, and it still invites the agents' account.
2. On every copy, paid or free, a versioned git `pre-push` hook refuses direct pushes to `develop`, `main` and `release/*` and pushes of `v*` tags. It binds people as a guard rail and agents as a rule.
3. Agents can't switch that hook off: the protect-files hook blocks `--no-verify` on `git push` and any change to `core.hooksPath`.
4. Agents can't merge a pull request whose `check` hasn't passed, on any copy.
5. `docs/setup.md` says what a free private copy gives up, including Actions minutes, and ADR 0002 records the change.

## Non-goals

- Binding people. On Free nothing can: a person can skip a client-side hook, and can edit files on `main` in the GitHub website.
- Code-owner review of rule files on Free. GitHub doesn't offer it there, and we don't rebuild it.
- An after-the-fact alarm in CI (approach C below).
- Changing or trimming the CI workflows to save Actions minutes.

## Anti-goals

- A paid copy that loses anything. Its rulesets stay the real enforcement, and the new hooks only add an earlier, friendlier error.
- Docs or script output that imply a free copy is protected the way a paid one is.
- A bypass that's easy for agents. For example, the `pre-push` hook must not skip itself when `CI` is set.

## Constraints

- **Rule files (ADR 0002).** Almost every file this touches is a rule file: `scripts/`, `.agents/`, `.claude/`, `.codex/`, `.github/`, `package.json` and `docs/adr/`. The new `.githooks/` becomes one too. Agents draft the change as a patch, and a person applies, commits and pushes it. The only files here that aren't rule files are `docs/setup.md`, `docs/process.md` and `GLOSSARY.md` (each if touched), `CHANGELOG.md` (one `[Unreleased]` line) and this spec.
- **No new dependencies.** The hook is a plain shell script turned on by `git config`. No husky or lefthook without the teammate's OK.
- **The ADR 0002 decision.** ADR 0002 rejected "the agent tools enforce everything" as the setup. Here agent tools enforce more only where GitHub can't, so ADR 0002 gets an amendment (or a new ADR it links to), written by a person.
- **CI pushes a tag.** `release-tag.yml` pushes `refs/tags/vX.Y.Z` and doesn't run `npm ci`, so the hook is never turned on there. That must stay true. A later change that adds `npm ci` to that job would break releases.
- **Actions minutes.** A private repository on Free gets about 2,000 Linux minutes a month. `e2e.yml` (up to 45 minutes) runs on every pull request into `develop` and `release/*`. When the minutes run out, `check` stops reporting, and agents can't merge (goal 4).

## Approaches

- **A. Warn and document only.** The script skips the rulesets and the docs explain. Small, and ADR 0002 stays as it is, but agents can still push straight to `develop`.
- **B. A, plus agent-side guards and a git `pre-push` hook.** Agents keep the paid copy's rules. People get a guard rail they can step over. **Chosen.** The template exists so agents work under rules people own, and B is the only approach that keeps that true without rulesets.
- **C. B, plus a CI workflow that opens an issue after a direct push or an unreviewed rule-file merge.** It catches people too, but only after the change has landed. It also spends minutes, and anyone with Write can edit the workflow. Not chosen.

The teammate also chose to run the `pre-push` hook on **every** copy, not only free ones: it's simpler, and it costs a paid copy nothing.

## Design

### 1. `scripts/setup-repo.sh`

Step 2 changes only around the rulesets:

- Before the ruleset loop, read `gh api repos/$repo --jq .private`.
- GitHub may refuse the rulesets at either of two calls: the `GET repos/$repo/rulesets` that lists the existing ones, which runs under `set -euo pipefail`, or the first POST. Which one does isn't verified yet, so check against a real private Free repository before planning, and handle both. If either fails on a private repository and GitHub's answer says the feature needs an upgrade, the script warns once, skips all the rulesets and goes on to the collaborator invite. A failure on a public repository, or any other failure, stops the script as now.
- The warning names what isn't enforced and points to `docs/setup.md`: PR-only changes to `develop`, `main` and `release/*`; the required `check`; people-only merges into `main`; code-owner review of rule files; and the tag rules.
- `--dry-run` can't know the answer without trying. It shows the POSTs as now, plus a line saying a Free private repository would skip them.
- A re-run (PR #64) keeps working. The skip happens again each time, and if the team upgrades later, a re-run creates the rulesets.
- Step 1's `git push origin develop` is the one direct push the process allows. The person setting up the copy has usually run `npm ci` already (setup.md §2), which turns the pre-push hook on, so the script pushes with `--no-verify` and a comment saying why. (Our call. The other way was to move `npm ci` later in setup.md, but a re-run after a stop would still hit the hook.)
- The closing "Next" lines add, for a skipped run: "Every teammate runs `npm install` so the pre-push hook is on."

### 2. The git `pre-push` hook

- `.githooks/pre-push` is a POSIX shell script and a new rule file.
- It reads the refs git passes on stdin and refuses a push whose remote ref is `refs/heads/develop`, `refs/heads/main`, `refs/heads/release/*` or `refs/tags/v*`, including deletes. The message names the ref and says to open a pull request (`docs/process.md`). It allows every other ref.
- One exception: it allows **creating** a `release/*` branch (old SHA all zeros), as a paid copy does: its "Protected branches" ruleset has no creation rule, and `docs/process.md` creates release branches by pushing them. (Our call, from the anti-goal.)
- It's turned on by a `prepare` script in `package.json`: `git config core.hooksPath .githooks`. The script must not fail outside a git checkout (an `npm ci` in a tarball, say).
- On a paid copy it fires before GitHub's rulesets would, with a clearer message. Nothing else changes.

### 3. The protect-files hook (`.agents/hooks/protect-files.mts`)

- Two new `PERSON_ONLY` patterns:
  - `git push` with `--no-verify`. `git push` has no short form of it (`-n` is `--dry-run`, which stays allowed).
  - Any command whose text names `core.hooksPath`. That covers `git config`, `git -c core.hooksPath=…` and `GIT_CONFIG_KEY_n=core.hooksPath`. It blocks reading the setting too, which costs nothing. (Our call: simpler than matching each form.)
  - `gh api` calls that merge a pull request (`pulls/<n>/merge`) or write a protected branch: a POST, PATCH or DELETE on `git/refs/heads/` for `develop`, `main` or `release/…`, and writes through the Contents API. On a paid copy the rulesets catch these. On Free the hooks are all there is. (Our call, from the anti-goal that a bypass mustn't be easy for agents.)
- An agent's shell can still edit `.git/config` directly. Denying that in the sandbox would break `git push -u` and `git branch --set-upstream-to`, so the teammate chose a warning instead:
  - Protect-files blocks any command whose text names `.git/config`.
  - At the start of each session, the agent checks that `git config core.hooksPath` is `.githooks`. If it isn't, it says so and tells the teammate to run `npm install`. For Claude Code that's the SessionStart hook (`.agents/hooks/session-identity.sh` or a sibling). For Codex it goes in its session-start hook if Codex has one, and otherwise in `.agents/codex.sh` before it starts `codex`. The builder checks which Codex supports.
- Writes to `.githooks/` are blocked like any rule file: add the path to the hook's list, to `sandbox.filesystem.denyWrite` in `.claude/settings.json` (which stops shell writes), to `.github/CODEOWNERS` and the list in ADR 0002.
- Tests go in `protect-files.test.ts`, for both what's blocked and near misses that must pass (`git push --dry-run`, `git config user.name`).

### 4. Agents merge only after `check` passes

- Today Claude Code asks before every `gh pr merge` (`.claude/settings.json`), and so does Codex (`.codex/rules/default.rules`). On a paid copy, the ruleset also refuses the merge until `check` passes. On Free, only the teammate's attention does.
- The new guard is a pre-tool hook, in protect-files or a sibling, for Claude Code and Codex. On `gh pr merge <n>`, it looks up the pull request's base, head and `check` result with `gh`. It blocks when the base is `main`: only people merge into `main` (ADR 0002), and on a paid copy the "Main: people merge" ruleset does the same. For any other base, it blocks unless `check` succeeded on that head. (Our call: without the `main` rule, one "yes" to the merge prompt would let an agent merge into `main`, and `release-tag.yml` would then tag a release.)
- It runs on every copy. On a paid copy it's redundant but harmless.
- **Open for the builder:** whether a hook may call `gh` (network, the agents' token, time limits), and what to do when the lookup fails. Fail closed: block, and say why.

### 5. Docs and the ADR

- `docs/setup.md` gets a short section: "A private copy on GitHub Free". It covers what GitHub enforces on a paid copy and doesn't here, what the hooks still do for agents and for people, the Actions-minutes limit (with the e2e workflow as the big user, and that it can be turned off under Actions settings because it isn't a required check), and that making the repository public, or upgrading and re-running the script, brings the rulesets back.
- §4 of `docs/setup.md` mentions the skipped-rulesets warning.
- **ADR 0002 amendment** (the person writes it, the agent drafts it):
  - In the enforcement table, add a "Free private copy" column: rule-file review is not enforced; only-people-merge-into-`main` binds agents only, by the merge guard (section 4); agents can't skip rules is the same.
  - Under "What the account doesn't cover", add the free plan.
  - Add `.githooks/` to the rule files.

## Tests

- `scripts/setup-repo.test.ts`: a fake `gh` that refuses the ruleset POST with GitHub's upgrade answer on a private repository. The run finishes, warns, and still sends the invite. The same refusal on a public repository stops it. A re-run after an upgrade creates the rulesets.
- A test for `.githooks/pre-push` against a temporary repository and a bare remote. It refuses each protected ref and a `v*` tag, including deletes, and allows a feature branch and a non-`v` tag.
- `protect-files.test.ts`: the new patterns, as in section 3.
- The merge guard: base `main`; `check` succeeded on the head, failed, pending, absent, or ran on an older head; and a failed lookup.
- `setup-repo.test.ts` also gets a run with `core.hooksPath` set to `.githooks`, so the step-1 push is tested with the hook on.
- The hook test also checks that creating a `release/*` branch is allowed, and updating or deleting one is refused.
- `test-reviewer` reviews the test changes (AGENTS.md).

## Left to the builder

- The exact text of GitHub's "needs an upgrade" answer, and how to match it without being brittle. Use the status code plus a substring, and test both.
- Whether the merge guard lives in protect-files or in its own hook file.
- How the hook test runs git (Jest with `child_process`, like `setup-repo.test.ts`).
- The order of the patches. Suggested: the hook and `prepare` first, then protect-files, then the merge guard, then setup-repo, then the docs and the ADR.

# Setting up a copy

How to make a new app from this template, and how a teammate joins one. When you're done, every check in [Check the copy](#7-check-the-copy) passes.

The template keeps its own values, such as its app ID, GitHub owner and Jira key, so it can build and run. A new copy starts with them too, and CI fails ("No template values") until step 4 replaces them.

## 1. What you need

- A Mac with [Xcode](https://developer.apple.com/xcode/) and an iOS simulator, and [Android Studio](https://developer.android.com/studio) with an emulator.
- Node 26, from `.nvmrc`: `nvm install` in the copy picks it up.
- The [GitHub CLI](https://cli.github.com), logged in as yourself: `gh auth login`.
- The [Maestro CLI](https://docs.maestro.dev).
- Claude Code or Codex, or both.
- A Jira site and a project key for the app, such as `SHOP`. Create a ticket for the setup, such as `SHOP-1`: every commit names one (`docs/process.md`).

## 2. Create the copy

1. On the template's GitHub page, choose **Use this template → Create a new repository**. Leave **Include all branches** off. You must be an admin of the new repository, so create it under your account or an organization where you are one.
2. Clone it, then install:

   ```bash
   nvm install
   npm ci
   ```

`npm ci` also turns on the pre-push hook in `.githooks/`, which refuses direct pushes to `develop`, `main` and `release/*`, and pushes of `v*` tags. They change through pull requests.

The copy has one branch, `develop`. Its first CI run fails on "No template values". That's expected until step 4.

## 3. Create the agents' GitHub account

Agents push, open pull requests and merge as their own account, so GitHub can tell their work from yours and enforce what ADR 0002 says: only people merge into `main`, and a rule-file change needs a code owner's approval.

**Already have one?** One agents' account can serve several copies, such as the template's and a test copy. Skip to step 4 and pass its login to `--agent-login`. Its `repo`-scope token works in every repository the account is invited to, so step 5 only adds it to the Keychain under the new copy's name. Your own account can be the code owner of several copies too.

To create one:

1. Sign up a new GitHub account for the copy's agents, such as `acme-agents`. GitHub allows one machine account per person, so use an email address of yours that no other account uses.
2. Signed in as that account, create a **classic** token with only the `repo` scope. Don't add `workflow`: then GitHub refuses any agent push that changes `.github/workflows/`. A fine-grained token doesn't work for a collaborator on a repository that a personal account owns.
3. Keep the token for step 5. Don't save it in a file.

## 4. Run the setup script

From the copy's root, on `develop`, with a clean working tree. Try it with `--dry-run` first: it shows the files it would change and the commands it would run, and changes nothing.

```bash
scripts/setup-repo.sh --dry-run --ticket SHOP-1 --app-slug shopping-list --scheme shoppinglist --ios-bundle-id com.acme.shopping-list --android-package com.acme.shoppinglist --agent-login acme-agents --jira-site acme.atlassian.net --jira-key SHOP
```

| Flag                | What it is                                                                     |
| ------------------- | ------------------------------------------------------------------------------ |
| `--ticket`          | The setup ticket, for the commit message                                       |
| `--app-slug`        | The app's name in `package.json` and `app.json`: lowercase letters and hyphens |
| `--scheme`          | The link scheme, such as `shoppinglist://`: lowercase letters and digits       |
| `--ios-bundle-id`   | The iOS bundle ID                                                              |
| `--android-package` | The Android package: no hyphens                                                |
| `--agent-login`     | The agents' account from step 3                                                |
| `--jira-site`       | Your Jira site, without `https://`                                             |
| `--jira-key`        | The Jira project key                                                           |
| `--code-owner`      | Optional. Who approves rule-file changes. Defaults to your GitHub login        |

Then run it again without `--dry-run`. It:

1. Replaces the template's values in every tracked file, starts a fresh `CHANGELOG.md` at version 0.1.0, and removes the template's build plan. It records your values in `scripts/template-copy.json`, then checks that no template value is left. A value you chose counts as yours even when it matches or contains the template's, such as a reused agents' account or an app slug built on the template's with `-test` added.
2. Commits that to `develop` and pushes it.
3. Sets up GitHub: merge commits only, a `main` branch, `develop` as the default branch, GitHub Actions allowed to create pull requests, the four rulesets in `.github/rulesets/`, and the agents' account invited with Write. A private repository on GitHub Free refuses rulesets: the script then skips them, says what that leaves unenforced, and goes on. See [A private copy on GitHub Free](#a-private-copy-on-github-free).

Its push to `develop` in step 2 is the one direct push the process allows, so it skips the pre-push hook.

If it stops partway, fix what it names and run it again with the same flags: it does only what is left. If it stopped before its commit, it leaves the replaced values uncommitted. Once you have fixed the problem, commit them yourself with the setup ticket's ID, then run it again.

## 5. Connect the agents' account

1. Signed in as the agents' account, accept the invitation to the repository.
2. Each teammate puts the token from step 3 in their own macOS Keychain, under the name the script printed (`<app-slug>-gh-agent`):

   ```bash
   security add-generic-password -a "$USER" -s shopping-list-gh-agent -w
   ```

   It asks for the token, so it never lands in your shell history.

3. Start the agent tools this way:
   - **Claude Code:** start it in the copy as usual. A line at the start of each session says which GitHub account git and `gh` use.
   - **Codex:** start it with `.agents/codex.sh`, not plain `codex`, which would use your own login.

Your own terminal keeps your login. `.agents/github-identity.sh` explains how.

## 6. Connect Jira

- **Claude Code:** the Atlassian server is in `.mcp.json`. Run `/mcp` and sign in.
- **Codex:** `codex mcp login atlassian`.

Agents act as you in Jira, within the limits of ADR 0006.

**The Test review job needs a Claude token.** It runs on every pull request (`.github/workflows/test-review.yml`) and reads the token from the `CLAUDE_CODE_OAUTH_TOKEN` repository secret. A copy doesn't get the template's secrets, so without this step the job fails with "Environment variable validation failed". Whoever set up the copy does it once, from its root, in their own terminal: setting a secret needs an admin, and the agents' account isn't one.

```bash
claude setup-token
gh secret set CLAUDE_CODE_OAUTH_TOKEN
```

The first command prints a token for your Claude subscription. The second asks for it, so it never lands in your shell history. The token lasts a year; renew it the same way.

## 7. Check the copy

All of these should pass:

1. On GitHub, the CI run for the setup commit on `develop` passes, including "No template values".
2. **Settings → Rules** lists four rulesets: "Protected branches (develop, main, release)", "Rule-file review", "Main: people merge (admin only)" and "Release tags (no move or delete)". On a private copy on GitHub Free it lists none, as the setup script said.
3. The four checks pass locally:

   ```bash
   npm run typecheck
   npm run lint
   npm run format:check
   npm test
   ```

4. The app builds and its flows pass on each platform: see `.maestro/README.md`.
5. An agent session uses the agents' account: in Claude Code or Codex, ask the agent to run `gh api user --jq .login`. It should print the agents' account.
6. An agent can start a ticket: ask it to run the `start-ticket` skill on a test ticket, with a dry run.
7. The pre-push hook is on: `git config core.hooksPath` prints `.githooks`.
8. The Test review job can reach Claude: **Settings → Secrets and variables → Actions** lists `CLAUDE_CODE_OAUTH_TOKEN`, and on the first pull request the job doesn't fail with "Environment variable validation failed".

## A private copy on GitHub Free

GitHub offers rulesets, protected branches and code owners in private repositories only on its paid plans (Pro for an account, Team for an organization). A public copy, or a private one on a paid plan, has all of this setup. A private copy on GitHub Free doesn't, and the setup script skips the rulesets there.

**What GitHub no longer enforces:**

- Changes to `develop`, `main` and `release/*` only through pull requests.
- The required `check` before a merge.
- Only people merge into `main` (ADR 0002).
- A code owner's approval of a rule-file change.
- The tag rules: no moving or deleting a `v*` tag.

**What still applies:**

- **To everyone:** the pre-push hook refuses direct pushes to `develop`, `main` and `release/*`, and pushes of `v*` tags. It's a guard rail, not a lock. A person can skip it with `--no-verify`, and edits on the GitHub website or through its API never meet it.
- **To agents, in Claude Code and Codex:**
  - They can't skip or switch off the pre-push hook.
  - They can't merge or write a protected branch through `gh api`.
  - They can't merge into `main`.
  - They can merge into `develop` or `release/*` only once `check` has passed on the pull request's head.
  - They still can't write rule files with their file tools.
  - Each session warns when the pre-push hook is off.
- **To people:** nothing but the hook. Code-owner review of rule files rests on the team's habit.

**Actions minutes.** A private repository on GitHub Free gets about 2,000 Linux minutes a month. The E2E workflow, up to 45 minutes per pull request, uses most of them. It isn't a required check, so you can turn it off under **Actions**. When the minutes run out, `check` stops reporting, and agents can't merge until next month or until you add a payment method.

To get the rulesets back, make the repository public or move to a paid plan, then run `scripts/setup-repo.sh` again with the same flags. It creates the rulesets it finds missing.

## Joining an existing copy

A teammate who joins a copy that is already set up needs only part of this:

1. Section 1, then clone the copy and run `nvm install` and `npm ci`. `npm ci` turns the pre-push hook on.
2. Get the agents' token from whoever keeps it, and add it to your Keychain (step 5).
3. Connect Jira (step 6).
4. Check items 3 to 7 of step 7.

Then read `AGENTS.md`, `docs/process.md` and `docs/agent-playbook.md`.

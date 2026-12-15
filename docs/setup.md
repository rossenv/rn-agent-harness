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
3. Sets up GitHub: merge commits only, a `main` branch, `develop` as the default branch, GitHub Actions allowed to create pull requests, the four rulesets in `.github/rulesets/`, and the agents' account invited with Write.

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

## 7. Check the copy

All of these should pass:

1. On GitHub, the CI run for the setup commit on `develop` passes, including "No template values".
2. **Settings → Rules** lists four rulesets: "Protected branches (develop, main, release)", "Rule-file review", "Main: people merge (admin only)" and "Release tags (no move or delete)".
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

## Joining an existing copy

A teammate who joins a copy that is already set up needs only part of this:

1. Section 1, then clone the copy and run `nvm install` and `npm ci`.
2. Get the agents' token from whoever keeps it, and add it to your Keychain (step 5).
3. Connect Jira (step 6).
4. Check items 3 to 6 of step 7.

Then read `AGENTS.md`, `docs/process.md` and `docs/agent-playbook.md`.

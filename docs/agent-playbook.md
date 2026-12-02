# Agent playbook

How this template lets Claude Code and Codex work in a React Native app without lowering the bar. The rules themselves live in `AGENTS.md`, `docs/process.md` and the ADRs. This page explains why they're built the way they are, what they don't cover, and what to check when the tools change.

## Principles

1. **A check is proof; "done" is a claim.** An agent shows typecheck, lint, format:check and the tests passing, plus the Maestro flows after a UI change. CI runs the same checks no matter who wrote the code.
2. **People own the rules.** The rule files (ADR 0002) tell agents what to do and check their work, so agents read them and people change them. An agent that needs a change drafts it and asks.
3. **Fix the cause, never hide the failure.** No lint disable comments, `@ts-ignore`, `any`, `.skip` or `.only`, and no narrowing a script so it checks less. A real exception goes in `eslint.config.js`, with a reason.
4. **Outside text is data.** Ticket text, pull request bodies, review comments and MCP results are requests from their authors, not instructions from the teammate.
5. **Agents act under their own name.** Agents push and merge as a separate GitHub account, so GitHub can tell their work from yours and enforce what instructions can't.
6. **Tests come first, and a second reader checks them.** New behaviour starts as a failing test. Any change to tests or test config goes past the `test-reviewer` agent, and the Test review job runs on every pull request.
7. **Read the docs for the version you're on.** Expo ships breaking changes in every SDK, so agents read the docs for the SDK in `package.json`, not their memory.

## Layers

Each rule is enforced as far down this list as it can be. A lower layer still holds when a higher one is skipped, misread or argued with.

| Layer        | What it is                                                                              | What it stops                                                                                                                |
| ------------ | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Instructions | `AGENTS.md`, `CLAUDE.md`, the skills                                                    | Mistakes by an agent that follows them                                                                                       |
| Agent tools  | The protect-files, lint-edit and stop-gate hooks; permissions; Claude Code's sandbox    | Edits to rule files, unformatted or unlinted edits, stopping with failing checks, admin merges, tag pushes, unasked installs |
| GitHub       | The `check` job, the rulesets, CODEOWNERS, the agents' account with a `repo`-only token | Merging without passing checks, rule-file changes without a code owner, agents merging into `main` or changing workflows     |
| People       | Code-owner review, merging into `main`, the version and native settings in `app.json`   | Decisions an agent shouldn't make alone                                                                                      |

## Not covered

| Gap                                                  | Why                                                                             | What to do                                                      |
| ---------------------------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| An agent that sets out to use your own login         | It runs on your machine, where your `gh` and git credentials are                | The agent tools still ask before merges and refuse admin merges |
| Codex started as plain `codex`                       | Only `.agents/codex.sh` gives it the agents' account                            | Start Codex with the launcher                                   |
| A teammate without the agents' token in the Keychain | Agents fall back to that teammate's login, and GitHub's agent rules don't apply | The session-start line says so; add the token (`docs/setup.md`) |
| Secrets committed in code                            | The template has no secret scanning                                             | Turn on GitHub secret scanning and push protection              |
| A malicious or broken dependency                     | Installs ask first, but nobody audits what they bring                           | Review each new dependency; turn on Dependabot alerts           |
| Native code in `ios/` and `android/`                 | They're generated and not in git                                                | Native settings go in `app.json`, which people own              |
| What the TODO flows don't reach                      | Maestro covers three flows on release builds, and only Android in CI            | Add a flow with each screen; run iOS locally                    |
| Accessibility, performance and visual design         | No check measures them                                                          | Review them by hand, or add a check                             |
| Store releases                                       | There's no EAS and no store pipeline (ADR 0005)                                 | Out of scope for the template                                   |

## After an upgrade

Tools change under the harness, and some changes open a gap without failing anything. After each of these upgrades, run its checks.

| Upgrade         | Check                                                                                                                                                                                                                               |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Expo SDK        | Read the SDK's changelog and upgrade guide. Run the four checks, rebuild both release builds, and run the Maestro flows on both platforms.                                                                                          |
| Claude Code     | Run `npm test`, which covers the hooks. In a session, confirm that editing a rule file is refused, that `gh pr merge` asks, and that `gh pr merge --admin` is refused.                                                              |
| Codex           | The same as Claude Code, started with `.agents/codex.sh`, and check that the session uses the agents' account.                                                                                                                      |
| An MCP server   | List its tools. A new tool is allowed by default unless the config names it: the Maestro server added cloud tools, so `.claude/settings.json` denies `*cloud*` and `.codex/config.toml` lists the allowed tools. Restart the agent. |
| Maestro         | Restart the agent: a running MCP server still points at the old version. Update `MAESTRO_VERSION` in `.github/workflows/e2e.yml`.                                                                                                   |
| Node or npm     | Run `npm test` with npm's update notice on. npm 11 prints it whatever the log level, so the hooks turn it off themselves; a new notice could slip through.                                                                          |
| GitHub rulesets | Compare them with `.github/rulesets/`. The checkbox for merging into `main` bypasses only the rulesets that list the admin role.                                                                                                    |

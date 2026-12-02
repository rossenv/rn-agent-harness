# React Native agent harness

A template for React Native apps built with Expo and Expo Router, where Claude Code and Codex work under rules that people own. It comes with a small TODO app, unit tests, Maestro flows and the CI that checks them.

- **Start a new app from it:** `docs/setup.md`.
- **How agents work here:** `AGENTS.md`, and the reasons behind it in `docs/agent-playbook.md`.
- **Branches, commits, releases:** `docs/process.md`. Decisions are in `docs/adr/`, and words in `GLOSSARY.md`.

## Run it

Use Node from `.nvmrc`, then install with `npm ci`. The project doesn't use EAS or Expo Go (ADR 0005): build it locally.

```bash
npx expo run:ios
npx expo run:android
```

The checks every change must pass:

```bash
npm run typecheck
npm run lint
npm run format:check
npm test
```

The Maestro flows run on release builds: see `.maestro/README.md`.

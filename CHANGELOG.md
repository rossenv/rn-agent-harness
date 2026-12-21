# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html). `docs/process.md` says who adds what: each feat or fix pull request adds one line under `[Unreleased]`, and the release pull request moves those lines under the new version.

## [Unreleased]

### Added

- A private copy on GitHub Free can be set up: `scripts/setup-repo.sh` skips the rulesets GitHub refuses there. On every copy, a pre-push hook refuses direct pushes to protected branches, and agents merge only after `check` passes and never into `main`. ([RNAH-9](https://rn-agent-harness.atlassian.net/browse/RNAH-9))

### Fixed

- `scripts/setup-repo.sh` can finish a setup that stopped partway, such as when the push failed: run it again with the same flags. ([RNAH-9](https://rn-agent-harness.atlassian.net/browse/RNAH-9))

## [0.3.0] - 2026-12-03

### Added

- `docs/setup.md` and `scripts/setup-repo.sh` turn a copy of this template into a new app's repository, and CI fails while a copy still has the template's own values. ([RNAH-9](https://rn-agent-harness.atlassian.net/browse/RNAH-9))

## [0.2.0] - 2026-12-03

### Added

- The list shows how many items are left to do, or "All done". ([RNAH-9](https://rn-agent-harness.atlassian.net/browse/RNAH-9))

## [0.1.1] - 2026-12-01

### Fixed

- If the saved items can't be read, the app says so and stops saving, instead of replacing them with an empty list. ([RNAH-9](https://rn-agent-harness.atlassian.net/browse/RNAH-9))

## [0.1.0] - 2026-12-01

### Added

- A TODO list screen and an item screen: add, complete and delete items, which are saved on the device. ([RNAH-9](https://rn-agent-harness.atlassian.net/browse/RNAH-9))

### Fixed

- Android shows dark status-bar icons in light mode, so the clock and battery are visible. ([RNAH-9](https://rn-agent-harness.atlassian.net/browse/RNAH-9))
- A link to an item that no longer exists offers a way back to the list. ([RNAH-9](https://rn-agent-harness.atlassian.net/browse/RNAH-9))

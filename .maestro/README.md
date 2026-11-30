# Maestro flows

End-to-end flows for the TODO app. They run on a release build, which carries its own JavaScript bundle, so Metro doesn't need to run (ADR 0005).

## Run them

You need the [Maestro CLI](https://docs.maestro.dev) and a booted emulator or simulator.

| Platform | 1. Build and install a release build | 2. Run every flow     |
| -------- | ------------------------------------ | --------------------- |
| Android  | `npm run e2e:build:android`          | `npm run e2e:android` |
| iOS      | `npm run e2e:build:ios`              | `npm run e2e:ios`     |

Rebuild after you change app code: the flows test the installed build, not your working tree. Each run command picks its platform, so an emulator and a simulator can both be booted. To pick a device, run `maestro test --device <id> .maestro`, and to run one flow, `maestro test .maestro/<flow>.yaml`.

## Run them in CI

`.github/workflows/e2e.yml` runs every flow on an Android emulator for each pull request into `develop` or `release/*`. It builds an x86_64-only release APK, and when a flow fails it keeps Maestro's screenshots and logs as the `maestro-output` artifact. It isn't a required check yet (ADR 0005). To change the Maestro version, change `MAESTRO_VERSION` in the workflow.

## Run them from an agent

Claude Code and Codex both start the `maestro` MCP server (`.mcp.json`, `.codex/config.toml`) through `.agents/maestro-mcp.sh`, which sets `ANDROID_HOME` if your shell doesn't. Build first with the npm script, then call `list_devices` for a device ID and `run` with `dir: .maestro` and that `device_id`. The Maestro Cloud tools are turned off.

After `brew upgrade maestro`, restart the agent. A server that is already running still points at the old version's files, and its tools fail with `io.grpc.NameResolverProvider: Error accessing configuration file`.

## How they're written

- Each top-level `.yaml` file is one flow. Maestro runs only the top level, so `subflows/` holds the shared steps, not flows.
- Start each flow with `subflows/launch.yaml`, which starts the app with no saved data. `subflows/restart.yaml` restarts it and keeps the data. The app ID differs by platform: `com.anonymous.rn-agent-harness` on iOS and `com.anonymous.rnagentharness` on Android, because Android package names can't contain hyphens. So both helpers launch by platform.
- Type into the new-item field with `subflows/type-title.yaml` and a `TITLE`. It checks the field holds exactly that text, and retypes if it doesn't: an emulator keyboard that's still starting can drop or autocorrect the first letters.
- Check a checkbox with `subflows/assert-checked.yaml` or `subflows/assert-unchecked.yaml` and an `ID`. Android reports the state in `checked`; iOS leaves `checked` false and reads it out as text ("checkbox, checked").
- Find elements by `testID`, which Maestro matches as `id`. Rows carry the item's ID, so match them with a pattern such as `todo-toggle-.*`.

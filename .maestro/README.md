# Maestro flows

End-to-end flows for the TODO app. They run on a release build, which carries its own JavaScript bundle, so Metro doesn't need to run (ADR 0005).

## Run them

1. Build and install a release build on a booted emulator or simulator:
   - Android: `npx expo run:android --variant release`
   - iOS: `npx expo run:ios --configuration Release`
2. Run every flow in this folder: `maestro test .maestro`

With more than one device booted, pick one with `maestro test --device <id> .maestro`.

## How they're written

- Each top-level `.yaml` file is one flow. Maestro runs only the top level, so `subflows/` holds the shared steps, not flows.
- Start each flow with `subflows/launch.yaml`, which starts the app with no saved data. `subflows/restart.yaml` restarts it and keeps the data. The app ID differs by platform: `com.anonymous.rn-agent-harness` on iOS and `com.anonymous.rnagentharness` on Android, because Android package names can't contain hyphens. So both helpers launch by platform.
- Type into the new-item field with `subflows/type-title.yaml` and a `TITLE`. It checks the field holds exactly that text, and retypes if it doesn't: an emulator keyboard that's still starting can drop or autocorrect the first letters.
- Check a checkbox with `subflows/assert-checked.yaml` or `subflows/assert-unchecked.yaml` and an `ID`. Android reports the state in `checked`; iOS leaves `checked` false and reads it out as text ("checkbox, checked").
- Find elements by `testID`, which Maestro matches as `id`. Rows carry the item's ID, so match them with a pattern such as `todo-toggle-.*`.

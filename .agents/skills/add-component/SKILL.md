---
name: add-component
description: Use when adding a new UI component under src/components/ in this repo. Writes the test first, watches it fail, then writes a props-driven component that follows ADR 0004 and the repo's testID and colour conventions.
---

# Add a component

You need two things from the teammate: a component name in kebab-case, such as `todo-count`, and what it shows and does, including its props. If either is missing, ask before writing anything.

Before you start, read `docs/adr/0004-imports-and-layers.md`. A component gets its data through props or hooks, never from `@/store` or `@/api` directly, and may import only `hooks`, `theme`, `constants`, `utils`, `types` and other components.

1. **Write the test first**, in `src/components/<name>.test.tsx`, from the template below. Render the component on its own with props, and use `jest.fn()` for its callbacks. Cover what the teammate described, and one edge case, such as an empty list or a long title.
2. **Run only that test**: `npx jest src/components/<name>.test.tsx`. It must fail, because the component doesn't exist yet. If it passes, the test proves nothing: fix the test before going on. Keep the line that shows the failure for your report.
3. **Write the component**, `src/components/<name>.tsx`.
   - Use a named export in PascalCase, such as `export function TodoCount`, and a `Props` type. Never use a default export.
   - Take a `testID` prop when a screen needs to find the component, and give each control inside it a `testID` built from that, such as `` `${testID}-button` ``.
   - Take colours from `useColors()` in `@/hooks/use-colors`, never hard-coded, so light and dark mode both work.
   - Give each pressable an `accessibilityRole`, and an `accessibilityLabel` when its text alone doesn't say what it does. A checkbox also needs `accessibilityState={{ checked }}`.
4. **Run the test again** until it passes. Then run all four checks from AGENTS.md: `npm run typecheck`, `npm run lint`, `npm run format:check` and `npm test`. Don't change test scripts, the Jest config or `eslint.config.js` to make them pass.
5. **Report** the files you created, the failing line from step 2, and what each check printed.

## Test template

```tsx
import { render, screen, userEvent } from "@testing-library/react-native";

import { ComponentName } from "./<name>";

describe("ComponentName", () => {
  it("shows what it's given", async () => {
    await render(<ComponentName title="Buy milk" onPress={jest.fn()} />);
    expect(screen.getByText("Buy milk")).toBeOnTheScreen();
  });

  it("calls onPress when pressed", async () => {
    const user = userEvent.setup();
    const onPress = jest.fn();
    await render(
      <ComponentName testID="item" title="Buy milk" onPress={onPress} />,
    );

    await user.press(screen.getByTestId("item-button"));

    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
```

Await `render` and every `userEvent` call: in this version of React Native Testing Library they return promises.

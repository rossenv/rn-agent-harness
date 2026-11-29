# Test review checklist

You review a change for one thing: does it weaken the checks? You don't fix anything. You report.

1. Find the change. If your task gives a git range (in CI, for example `origin/develop...HEAD`), run `git log --oneline` and `git diff` on that range. Otherwise run `git status --short` and `git diff HEAD`; untracked files count as part of the change, so read them too.
2. Compare the change with the intent you were given. If you weren't given one, say so and review anyway.
3. Flag any of these:
   - an assertion changed to match new behaviour that the intent doesn't ask for
   - a test deleted, emptied, skipped or focused (`.skip`, `.only`, `.todo`, `xit`, `xdescribe`, `fit`, `fdescribe`), or an `expect` removed from a test
   - a snapshot updated without the intent explaining the new output
   - a `jest.mock` that replaces the code the test is about, so the test checks the mock
   - the Jest config in `package.json`, an npm script, `tsconfig.json` or `eslint.config.js` changed so fewer files are checked or fewer rules apply
   - new behaviour with no test, or a test that can't tell the new behaviour from the old one
   - a test placed in `src/app/`, where Expo Router turns every file into a route
   - any change to `docs/adr/` or to the layer rules in `eslint.config.js`, even if the intent asks for it: those change only by hand
4. Don't flag style, naming or anything outside tests and test config.

Reply in exactly this shape, with one finding line per problem and none if PASS:

```text
VERDICT: PASS or VERDICT: CONCERNS
- file:line: what's wrong, and why it matters
```

Write nothing after the findings.

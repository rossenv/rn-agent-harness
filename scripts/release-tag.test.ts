import { tagDecision } from "./release-tag";

describe("tagDecision", () => {
  const head = "a".repeat(40);
  const other = "b".repeat(40);
  const changelog = [
    "# Changelog",
    "",
    "## [Unreleased]",
    "",
    "## [0.1.0] - 2026-12-01",
    "",
    "### Added",
  ].join("\n");

  it("creates the tag for a new version", () => {
    expect(
      tagDecision({ version: "0.1.0", changelog, tagCommit: null, head }),
    ).toEqual({ action: "create", tag: "v0.1.0" });
  });

  it("does nothing when the tag already points at this commit", () => {
    expect(
      tagDecision({ version: "0.1.0", changelog, tagCommit: head, head }),
    ).toEqual({ action: "skip", tag: "v0.1.0" });
  });

  it("fails when the version is already tagged on another commit", () => {
    const decision = tagDecision({
      version: "0.1.0",
      changelog,
      tagCommit: other,
      head,
    });
    expect(decision.action).toBe("fail");
    expect(decision).toHaveProperty(
      "problem",
      expect.stringContaining(`v0.1.0 already tags ${other}`),
    );
  });

  it("fails when CHANGELOG.md has no section for the version", () => {
    const decision = tagDecision({
      version: "0.2.0",
      changelog,
      tagCommit: null,
      head,
    });
    expect(decision.action).toBe("fail");
    expect(decision).toHaveProperty(
      "problem",
      expect.stringContaining('no "## [0.2.0]" section'),
    );
  });

  it.each([
    ["only under [Unreleased]", "## [Unreleased]\n\n- 0.1.0 is coming"],
    ["in a heading for a longer version", "## [0.1.0-rc.1] - 2026-12-01"],
    ["in a heading for a later version", "## [10.1.0] - 2026-12-01"],
    ["in a link reference", "[0.1.0]: https://example.com/v0.1.0"],
    ["in a deeper heading", "### [0.1.0] - 2026-12-01"],
    ["in the middle of a line", "See ## [0.1.0] - 2026-12-01"],
    ["with text straight after the bracket", "## [0.1.0]x - 2026-12-01"],
    ["with other characters where the dots go", "## [0x1x0] - 2026-12-01"],
  ])("doesn't count the version %s as its section", (_case, text) => {
    expect(
      tagDecision({ version: "0.1.0", changelog: text, tagCommit: null, head })
        .action,
    ).toBe("fail");
  });

  it.each([
    ["at the end of the file", "# Changelog\n\n## [0.1.0]"],
    ["at the end of a line", "# Changelog\n\n## [0.1.0]\n\n### Added"],
  ])("counts a bare heading %s as the section", (_case, text) => {
    expect(
      tagDecision({ version: "0.1.0", changelog: text, tagCommit: null, head })
        .action,
    ).toBe("create");
  });

  it("checks the changelog before the tag", () => {
    const decision = tagDecision({
      version: "0.2.0",
      changelog,
      tagCommit: head,
      head,
    });
    expect(decision.action).toBe("fail");
  });
});

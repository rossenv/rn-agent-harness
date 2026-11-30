import { nextInChain, openReleases } from "./chain";

describe("nextInChain", () => {
  const twoReleases = ["release/v0.2.0", "release/v0.1.0"];

  it("goes from main to the oldest open release", () => {
    expect(nextInChain("main", twoReleases)).toBe("release/v0.1.0");
  });

  it("goes from a release to the next newer release", () => {
    expect(nextInChain("release/v0.1.0", twoReleases)).toBe("release/v0.2.0");
  });

  it("goes from the newest release to develop", () => {
    expect(nextInChain("release/v0.2.0", twoReleases)).toBe("develop");
  });

  it("goes from main to develop when no release is open", () => {
    expect(nextInChain("main", [])).toBe("develop");
  });

  it("orders releases by version number, not as text", () => {
    const releases = ["release/v1.10.0", "release/v1.9.0", "release/v1.9.10"];
    expect(nextInChain("main", releases)).toBe("release/v1.9.0");
    expect(nextInChain("release/v1.9.0", releases)).toBe("release/v1.9.10");
    expect(nextInChain("release/v1.9.10", releases)).toBe("release/v1.10.0");
    expect(nextInChain("release/v1.10.0", releases)).toBe("develop");
  });

  it("skips releases older than the source", () => {
    const releases = ["release/v0.1.0", "release/v0.3.0"];
    expect(nextInChain("release/v0.2.0", releases)).toBe("release/v0.3.0");
  });

  it("ignores branches that aren't release branches", () => {
    const branches = [
      "release/v0.1",
      "release/next",
      "release/v1.0.0-rc.1",
      "feat/ABC-1-x",
    ];
    expect(nextInChain("main", branches)).toBe("develop");
  });

  it.each(["develop", "feat/ABC-12-add-todo", "release/next"])(
    "returns null for %s, which isn't in the chain or is its end",
    (source) => {
      expect(nextInChain(source, twoReleases)).toBeNull();
    },
  );
});

describe("openReleases", () => {
  const released = new Set(["release/v0.1.0"]);
  const isMerged = (branch: string) => released.has(branch);

  it("keeps the release branches main doesn't contain yet", () => {
    expect(
      openReleases(
        ["release/v0.1.0", "release/v0.2.0", "release/v0.3.0"],
        isMerged,
      ),
    ).toEqual(["release/v0.2.0", "release/v0.3.0"]);
  });

  it("leaves out branches that aren't release branches", () => {
    expect(
      openReleases(
        ["main", "develop", "feat/ABC-1-x", "release/next"],
        isMerged,
      ),
    ).toEqual([]);
  });

  it("sends a hotfix on main past a released branch that was never deleted", () => {
    const branches = ["release/v0.1.0", "release/v0.2.0"];
    expect(nextInChain("main", openReleases(branches, isMerged))).toBe(
      "release/v0.2.0",
    );
  });
});

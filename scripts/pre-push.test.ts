// .githooks/pre-push, run by real pushes from a small repository to a bare origin.
// It refuses direct pushes to develop, main and release/*, and pushes of v* tags (ADR 0002).
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(__dirname, "..");
const HOOKS = join(ROOT, ".githooks");

jest.setTimeout(30_000);

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const push = (cwd: string, args: string[], env: Record<string, string> = {}) =>
  spawnSync("git", ["push", ...args], {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });

// The origin's ref, or "" when it has none.
const remoteRef = (origin: string, ref: string) =>
  spawnSync("git", ["rev-parse", "--verify", "--quiet", ref], {
    cwd: origin,
    encoding: "utf8",
  }).stdout.trim();

let dir = "";
let origin = "";
let copy = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pre-push-"));
  origin = join(dir, "origin.git");
  copy = join(dir, "copy");
  git(dir, "init", "-q", "--bare", "-b", "develop", origin);
  git(dir, "init", "-q", "-b", "develop", copy);
  git(copy, "config", "user.name", "Test");
  git(copy, "config", "user.email", "test@example.com");
  git(copy, "remote", "add", "origin", origin);
  writeFileSync(join(copy, "a.txt"), "a\n");
  git(copy, "add", "-A");
  git(copy, "commit", "-q", "-m", "First");
  // Before the hook is on: the protected branches exist on the origin.
  git(
    copy,
    "push",
    "-q",
    "origin",
    "HEAD:develop",
    "HEAD:main",
    "HEAD:release/1.2.0",
  );
  git(copy, "config", "core.hooksPath", HOOKS);
  writeFileSync(join(copy, "a.txt"), "b\n");
  git(copy, "commit", "-q", "-am", "Second");
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("refused", () => {
  it.each([
    [["origin", "HEAD:develop"], "refs/heads/develop"],
    [["origin", "HEAD:main"], "refs/heads/main"],
    [["origin", "HEAD:release/1.2.0"], "refs/heads/release/1.2.0"],
    [["--delete", "origin", "release/1.2.0"], "refs/heads/release/1.2.0"],
    [["origin", "--delete", "develop"], "refs/heads/develop"],
  ])("git push %j", (args, ref) => {
    const before = remoteRef(origin, ref);
    const run = push(copy, args);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain(`${ref} is protected`);
    expect(remoteRef(origin, ref)).toBe(before);
  });

  it("refuses a v* tag", () => {
    git(copy, "tag", "v1.2.0");
    const run = push(copy, ["origin", "v1.2.0"]);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("refs/tags/v1.2.0 is protected");
    expect(remoteRef(origin, "refs/tags/v1.2.0")).toBe("");
  });

  it("refuses with CI=true too", () => {
    const run = push(copy, ["origin", "HEAD:develop"], { CI: "true" });
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("refs/heads/develop is protected");
  });

  it("runs in a linked worktree", () => {
    const tree = join(dir, "tree");
    git(copy, "worktree", "add", "-q", "-b", "feat/ABC-2-y", tree);
    const run = push(tree, ["origin", "HEAD:develop"]);
    expect(run.status).not.toBe(0);
    expect(run.stderr).toContain("refs/heads/develop is protected");
  });
});

describe("allowed", () => {
  it("pushes a work branch, then deletes it", () => {
    git(copy, "switch", "-q", "-c", "feat/ABC-1-x");
    expect(push(copy, ["-u", "origin", "feat/ABC-1-x"]).status).toBe(0);
    expect(remoteRef(origin, "refs/heads/feat/ABC-1-x")).not.toBe("");
    expect(push(copy, ["origin", "--delete", "feat/ABC-1-x"]).status).toBe(0);
    expect(remoteRef(origin, "refs/heads/feat/ABC-1-x")).toBe("");
  });

  it("creates a new release branch", () => {
    expect(push(copy, ["origin", "HEAD:release/9.9.9"]).status).toBe(0);
    expect(remoteRef(origin, "refs/heads/release/9.9.9")).toBe(
      git(copy, "rev-parse", "HEAD"),
    );
  });

  it("pushes a tag that isn't a version", () => {
    git(copy, "tag", "build-7");
    expect(push(copy, ["origin", "build-7"]).status).toBe(0);
  });
});

describe("the prepare script", () => {
  const prepare = (
    JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    }
  ).scripts.prepare;

  it("turns the hook on", () => {
    git(copy, "config", "--unset", "core.hooksPath");
    expect(
      spawnSync("sh", ["-c", prepare ?? "exit 1"], { cwd: copy }).status,
    ).toBe(0);
    expect(git(copy, "config", "core.hooksPath")).toBe(".githooks");
  });

  it("doesn't fail outside a git checkout", () => {
    const plain = mkdtempSync(join(tmpdir(), "no-git-"));
    try {
      const run = spawnSync("sh", ["-c", prepare ?? "exit 1"], {
        cwd: plain,
        env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() },
      });
      expect(run.status).toBe(0);
    } finally {
      rmSync(plain, { recursive: true, force: true });
    }
  });
});

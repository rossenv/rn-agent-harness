// check-git-hooks.sh, which session-identity.sh and codex.sh run at the start of each session.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");
const SCRIPT = resolve(__dirname, "check-git-hooks.sh");
const WARNING =
  "Git hooks: the pre-push hook is off in this clone, so nothing stops a direct push to develop, main or release/*. Tell the teammate to run npm install.";

let dir = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "check-git-hooks-"));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const repo = (hooksPath?: string) => {
  execFileSync("git", ["init", "-q", dir]);
  if (hooksPath)
    execFileSync("git", ["-C", dir, "config", "core.hooksPath", hooksPath]);
};

const ENV = { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() };

const check = () => {
  const run = spawnSync("sh", [SCRIPT, dir], { encoding: "utf8", env: ENV });
  return { status: run.status, out: run.stdout.trim() };
};

it("says nothing when the pre-push hook is on", () => {
  repo(".githooks");
  expect(check()).toEqual({ status: 0, out: "" });
});

it("warns when the hook path isn't set", () => {
  repo();
  expect(check()).toEqual({ status: 0, out: WARNING });
});

it("warns when the hook path points somewhere else", () => {
  repo("/dev/null");
  expect(check()).toEqual({ status: 0, out: WARNING });
});

it("exits 0 outside a git repository", () => {
  expect(check().status).toBe(0);
});

describe("runs at the start of each session", () => {
  // A clone with the hook off, holding the real session scripts.
  const clone = () => {
    repo();
    for (const file of [
      ".agents/codex.sh",
      ".agents/github-identity.sh",
      ".agents/hooks/session-identity.sh",
      ".agents/hooks/check-git-hooks.sh",
    ]) {
      mkdirSync(join(dir, file, ".."), { recursive: true });
      copyFileSync(join(ROOT, file), join(dir, file));
    }
  };

  it("in Claude Code, from the SessionStart hook", () => {
    clone();
    writeFileSync(join(dir, "env"), "");
    const run = spawnSync("sh", [".agents/hooks/session-identity.sh"], {
      cwd: dir,
      encoding: "utf8",
      env: {
        ...ENV,
        CLAUDE_PROJECT_DIR: dir,
        CLAUDE_ENV_FILE: join(dir, "env"),
      },
    });
    expect(run.status).toBe(0);
    expect(run.stdout).toContain(WARNING);
  });

  it("in Codex, from codex.sh before it starts codex", () => {
    clone();
    const bin = join(dir, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "codex"), "#!/bin/sh\necho codex started\n");
    chmodSync(join(bin, "codex"), 0o755);
    const run = spawnSync("sh", [".agents/codex.sh"], {
      cwd: dir,
      encoding: "utf8",
      env: { ...ENV, PATH: `${bin}:${process.env.PATH ?? ""}` },
    });
    expect(run.stderr).toContain(WARNING);
    expect(run.stdout).toContain("codex started");
  });
});

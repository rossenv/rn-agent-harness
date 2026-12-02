import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { trackedTextFiles } from "./template-files.ts";

let root: string;

function git(...args: string[]) {
  execFileSync("git", args, { cwd: root, stdio: "ignore" });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "template-files-"));
  git("init", "-q");
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("trackedTextFiles", () => {
  it("reads tracked text files, and leaves out untracked ones", () => {
    mkdirSync(join(root, "docs"));
    writeFileSync(join(root, "docs/a.md"), "hello\n");
    git("add", "docs/a.md");
    writeFileSync(join(root, "untracked.md"), "not mine\n");

    expect(trackedTextFiles(root)).toEqual([
      { path: "docs/a.md", text: "hello\n" },
    ]);
  });

  it("leaves out symlinks and binary files", () => {
    mkdirSync(join(root, "real"));
    writeFileSync(join(root, "real/a.md"), "hello\n");
    symlinkSync("real", join(root, "link"), "dir");
    writeFileSync(join(root, "icon.png"), Buffer.from([0x89, 0x50, 0, 1]));
    git("add", "-A");

    expect(trackedTextFiles(root).map((file) => file.path)).toEqual([
      "real/a.md",
    ]);
  });

  it("leaves out a tracked file that was deleted but not yet committed", () => {
    writeFileSync(join(root, "gone.md"), "bye\n");
    writeFileSync(join(root, "kept.md"), "hi\n");
    git("add", "-A");
    rmSync(join(root, "gone.md"));

    expect(trackedTextFiles(root).map((file) => file.path)).toEqual([
      "kept.md",
    ]);
  });
});

// The files the template check reads and setup-repo.sh rewrites: every tracked text file.
// Symlinks (.claude/skills/* point into .agents/skills/), binary files and deleted files are left out.
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

export function trackedTextFiles(
  root: string,
): { path: string; text: string }[] {
  return (
    execFileSync("git", ["ls-files", "-z"], {
      cwd: root,
      encoding: "utf8",
    })
      .split("\0")
      .filter(Boolean)
      // A file deleted but not yet committed is still tracked: lstat finds nothing then.
      .filter(
        (path) =>
          lstatSync(resolve(root, path), { throwIfNoEntry: false })?.isFile() ??
          false,
      )
      .map((path) => ({
        path,
        text: readFileSync(resolve(root, path), "utf8"),
      }))
      .filter(({ text }) => !text.includes("\0"))
  );
}

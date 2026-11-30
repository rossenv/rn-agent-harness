// Prints the branch that a back-merge from <source> goes into, or nothing when there is none.
// The back-merge workflow runs it after a push to main or a release branch.
//
//   node scripts/next-in-chain.ts <source>
//
// It reads the remote branches, so fetch them first. scripts/chain.ts decides which release
// branches are still open and where the chain goes next.
import { execFileSync } from "node:child_process";

import { nextInChain, openReleases } from "./chain.ts";

function git(args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8" });
}

function isMergedIntoMain(branch: string): boolean {
  try {
    git(["merge-base", "--is-ancestor", `origin/${branch}`, "origin/main"]);
    return true;
  } catch {
    return false;
  }
}

const source = process.argv[2];
if (!source) {
  console.error("Usage: node scripts/next-in-chain.ts <source>");
  process.exit(2);
}

// refs/remotes/origin/release/v1.2.3 → release/v1.2.3
const remoteBranches = git([
  "for-each-ref",
  "--format=%(refname:lstrip=3)",
  "refs/remotes/origin/",
])
  .split("\n")
  .filter((branch) => branch !== "");

const target = nextInChain(
  source,
  openReleases(remoteBranches, isMergedIntoMain),
);
if (target) console.log(target);

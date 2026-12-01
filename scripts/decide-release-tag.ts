// Prints what the release-tag workflow should do with this commit: "create vX.Y.Z" or
// "skip vX.Y.Z". Exits 1 and prints the problem when the merge into main needs fixing.
//
//   node scripts/decide-release-tag.ts <head-sha>
//
// Run it from the repository root, with the tags fetched.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { tagDecision } from "./release-tag.ts";

function tagCommit(tag: string): string | null {
  try {
    return execFileSync(
      "git",
      ["rev-parse", "-q", "--verify", `refs/tags/${tag}^{commit}`],
      { encoding: "utf8" },
    ).trim();
  } catch {
    return null;
  }
}

const head = process.argv[2];
if (!head) {
  console.error("Usage: node scripts/decide-release-tag.ts <head-sha>");
  process.exit(2);
}

const packageJson: unknown = JSON.parse(readFileSync("package.json", "utf8"));
const version =
  typeof packageJson === "object" &&
  packageJson !== null &&
  "version" in packageJson &&
  typeof packageJson.version === "string"
    ? packageJson.version
    : "";

const decision = tagDecision({
  version,
  changelog: readFileSync("CHANGELOG.md", "utf8"),
  tagCommit: tagCommit(`v${version}`),
  head,
});

if (decision.action === "fail") {
  console.error(decision.problem);
  process.exit(1);
}
console.log(`${decision.action} ${decision.tag}`);

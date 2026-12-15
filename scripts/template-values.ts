// The template's values (scripts/template.ts), from the command line.
//
//   node scripts/template-values.ts check
//     CI runs it. In the template it passes. In a copy it fails while any template value is left.
//   node scripts/template-values.ts apply [--dry-run] --appSlug shopping-list --scheme ... (every key)
//     scripts/setup-repo.sh runs it once in a new copy. It replaces the values in every tracked
//     text file, starts a fresh CHANGELOG.md at 0.1.0, removes the template's build plan, and
//     records the copy's values in scripts/template-copy.json, so the check can tell a value the copy
//     chose (its agents' account, say, reused from the template) from one left over.
//     Once that record exists, apply changes nothing, and refuses values that differ from it.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

import { trackedTextFiles } from "./template-files.ts";
import {
  applyValues,
  findTemplateValues,
  freshChangelog,
  isTemplateRepo,
  repoFromRemote,
  resetVersion,
  SKIPPED_FILES,
  TEMPLATE_REPO,
  validateValues,
  type Key,
  type Values,
} from "./template.ts";

// The template's own history, which a copy doesn't need.
const TEMPLATE_ONLY_FILES = ["docs/build-plan.md"];
// The copy's values, which apply writes and the check reads.
const RECORD = "scripts/template-copy.json";
// How many "version" fields each file starts with: package-lock.json has the root and packages[""].
const VERSION_FIELDS: [string, number][] = [
  ["package.json", 1],
  ["app.json", 1],
  ["package-lock.json", 2],
];

function currentRepo(): string {
  if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
  try {
    return repoFromRemote(
      execFileSync("git", ["remote", "get-url", "origin"], {
        encoding: "utf8",
      }),
    );
  } catch {
    return "";
  }
}

// The copy's record of its values, or undefined before apply has run.
function readRecord(): Partial<Values> | undefined {
  if (!existsSync(RECORD)) return undefined;
  try {
    return JSON.parse(readFileSync(RECORD, "utf8"));
  } catch {
    throw new Error(
      `${RECORD} isn't valid JSON. apply writes it; restore it from git.`,
    );
  }
}

function check(): number {
  const repo = currentRepo();
  if (isTemplateRepo(repo)) {
    console.log(
      `This is the template (${TEMPLATE_REPO}), so its own values stay.`,
    );
    return 0;
  }
  const problems = findTemplateValues(
    trackedTextFiles("."),
    readRecord() ?? {},
  );
  if (problems.length === 0) return 0;
  console.error(
    `${repo || "This repository"} still has the template's values. ` +
      "Run scripts/setup-repo.sh as docs/setup.md says:",
  );
  for (const problem of problems) console.error(`  ${problem}`);
  return 1;
}

function parseValues(args: string[]): Partial<Values> {
  const values: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i] ?? "";
    if (!flag.startsWith("--") || args[i + 1] === undefined)
      throw new Error(`Expected --<key> <value>, got "${flag}".`);
    values[flag.slice(2)] = args[i + 1] ?? "";
  }
  return values;
}

// A second pass would reset the changelog and the version, and replace the template's name again
// inside a name the copy built on it.
function compareWithRecord(values: Values, record: Partial<Values>): number {
  const different = (Object.keys(values) as Key[]).filter(
    (key) => values[key] !== record[key],
  );
  if (different.length === 0) {
    console.log(`The values are already replaced (${RECORD}).`);
    return 0;
  }
  console.error(
    `The values are already replaced, with others than these. See ${RECORD}:`,
  );
  for (const key of different)
    console.error(`  ${key} is "${record[key]}" there, not "${values[key]}"`);
  return 1;
}

function apply(args: string[]): number {
  const dryRun = args[0] === "--dry-run";
  const given = parseValues(dryRun ? args.slice(1) : args);
  const problems = validateValues(given);
  if (problems.length > 0) {
    for (const problem of problems) console.error(problem);
    return 1;
  }
  const values = given as Values;
  const record = readRecord();
  if (record) return compareWithRecord(values, record);
  const changes = new Map<string, string>();
  for (const { path, text } of trackedTextFiles(".")) {
    if (SKIPPED_FILES.includes(path) || TEMPLATE_ONLY_FILES.includes(path))
      continue;
    let next = applyValues(text, values);
    if (path === "CHANGELOG.md") next = freshChangelog(next);
    const fields = VERSION_FIELDS.find(([file]) => file === path)?.[1];
    if (fields) next = resetVersion(next, fields);
    if (next !== text) changes.set(path, next);
  }
  for (const [path, text] of changes) {
    console.log(`${dryRun ? "would change" : "changed"} ${path}`);
    if (!dryRun) writeFileSync(path, text);
  }
  for (const path of TEMPLATE_ONLY_FILES.filter((file) => existsSync(file))) {
    console.log(`${dryRun ? "would remove" : "removed"} ${path}`);
    if (!dryRun) rmSync(path);
  }
  console.log(`${dryRun ? "would write" : "wrote"} ${RECORD}`);
  if (!dryRun) writeFileSync(RECORD, `${JSON.stringify(values, null, 2)}\n`);
  return 0;
}

function main(args: string[]): number {
  const [command, ...rest] = args;
  try {
    if (command === "check" && rest.length === 0) return check();
    if (command === "apply") return apply(rest);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  console.error(
    "Usage: template-values.ts check | apply [--dry-run] --<key> <value> ...",
  );
  return 1;
}

process.exitCode = main(process.argv.slice(2));

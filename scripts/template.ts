// The values that make this repository the template, as pure functions.
// scripts/setup-repo.sh replaces them in a new copy (docs/setup.md), and CI fails in a copy
// while any is left. In the template itself the check passes, so it keeps building and running.
// The CLI is scripts/template-values.ts.

export const TEMPLATE_REPO = "rossenv/rn-agent-harness";

export type Key =
  | "githubRepo"
  | "codeOwner"
  | "agentLogin"
  | "agentId"
  | "keychainService"
  | "jiraSite"
  | "jiraKey"
  | "iosBundleId"
  | "androidPackage"
  | "scheme"
  | "appSlug";

export type Values = Record<Key, string>;

type Field = { key: Key; value: string; pattern: RegExp; example: string };

// The template's values. A longer value comes before a shorter one inside it.
const FIELDS: Field[] = [
  {
    key: "githubRepo",
    value: TEMPLATE_REPO,
    pattern: /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/,
    example: "acme/shopping-list",
  },
  {
    key: "iosBundleId",
    value: "com.anonymous.rn-agent-harness",
    pattern: /^[A-Za-z][A-Za-z0-9-]*(\.[A-Za-z][A-Za-z0-9-]*)+$/,
    example: "com.acme.shopping-list",
  },
  {
    key: "androidPackage",
    value: "com.anonymous.rnagentharness",
    pattern: /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/,
    example: "com.acme.shoppinglist",
  },
  {
    key: "jiraSite",
    value: "rn-agent-harness.atlassian.net",
    pattern: /^[a-z0-9-]+\.atlassian\.net$/,
    example: "acme.atlassian.net",
  },
  {
    key: "keychainService",
    value: "rn-agent-harness-gh-agent",
    pattern: /^[A-Za-z0-9._-]+$/,
    example: "shopping-list-gh-agent",
  },
  {
    key: "appSlug",
    value: "rn-agent-harness",
    pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/,
    example: "shopping-list",
  },
  {
    key: "scheme",
    value: "rnagentharness",
    pattern: /^[a-z][a-z0-9]*$/,
    example: "shoppinglist",
  },
  {
    key: "agentId",
    value: "361872766",
    pattern: /^[0-9]+$/,
    example: "123456789",
  },
  {
    key: "agentLogin",
    value: "CodyKnox",
    pattern: /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/,
    example: "acme-agents",
  },
  {
    key: "codeOwner",
    value: "rossenv",
    pattern: /^[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/,
    example: "alice",
  },
  {
    key: "jiraKey",
    value: "RNAH",
    pattern: /^[A-Z][A-Z0-9]+$/,
    example: "SHOP",
  },
];

export const TEMPLATE_VALUES: { key: Key; value: string }[] = FIELDS.map(
  ({ key, value }) => ({ key, value }),
);

// These two hold the template's values on purpose: the check reads them from here.
export const SKIPPED_FILES = [
  "scripts/template.ts",
  "scripts/template.test.ts",
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// Each value as a whole word: not inside a longer run of letters and digits.
// Alternatives in table order, so a longer value wins over a shorter one inside it.
const ANY_VALUE = new RegExp(
  `(?<![A-Za-z0-9])(?:${FIELDS.map((f) => escape(f.value)).join("|")})(?![A-Za-z0-9])`,
  "g",
);

const KEY_OF = new Map(FIELDS.map((f) => [f.value, f.key]));

export function isTemplateRepo(repo: string): boolean {
  return repo.toLowerCase() === TEMPLATE_REPO.toLowerCase();
}

// "owner/name" from a GitHub remote URL, or "" for any other remote.
export function repoFromRemote(url: string): string {
  const match = url
    .trim()
    .match(/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?\/?$/);
  return match?.[1] ?? "";
}

// One pass, so a new value is never replaced again.
export function applyValues(text: string, values: Values): string {
  return text.replace(ANY_VALUE, (found) => {
    const key = KEY_OF.get(found);
    return key ? values[key] : found;
  });
}

export function findTemplateValues(
  files: { path: string; text: string }[],
): string[] {
  const problems: string[] = [];
  for (const { path, text } of files) {
    if (SKIPPED_FILES.includes(path)) continue;
    text.split("\n").forEach((line, index) => {
      for (const [found] of line.matchAll(ANY_VALUE)) {
        problems.push(
          `${path}:${index + 1}: "${found}" (${KEY_OF.get(found)})`,
        );
      }
    });
  }
  return problems;
}

export function validateValues(values: Partial<Values>): string[] {
  const problems: string[] = [];
  for (const { key, value, pattern, example } of FIELDS) {
    const given = values[key];
    if (given === undefined || given === "") {
      problems.push(`${key} is missing, for example "${example}".`);
    } else if (given === value) {
      problems.push(`${key} is still the template's "${value}".`);
    } else if (!pattern.test(given)) {
      problems.push(`${key} "${given}" isn't valid, for example "${example}".`);
    }
  }
  return problems;
}

// A new copy starts its own history: the changelog's intro and an empty [Unreleased].
export function freshChangelog(text: string): string {
  const heading = "## [Unreleased]";
  const at = text.indexOf(heading);
  if (at === -1) throw new Error(`CHANGELOG.md has no "${heading}" heading.`);
  return `${text.slice(0, at)}${heading}\n`;
}

// Sets the first `count` "version" fields to 0.1.0, where a new copy starts (docs/process.md).
export function resetVersion(text: string, count: number): string {
  let left = count;
  const result = text.replace(/"version": "[^"]*"/g, (found) =>
    left-- > 0 ? '"version": "0.1.0"' : found,
  );
  if (left > 0)
    throw new Error(
      `Expected ${count} "version" fields, found ${count - left}.`,
    );
  return result;
}

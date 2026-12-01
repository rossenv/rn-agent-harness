// Decides what the release-tag workflow does after a merge into main (docs/process.md,
// "Versions and the changelog"). A pure function; scripts/decide-release-tag.ts feeds it git data.

export type TagInput = {
  version: string; // from package.json
  changelog: string; // CHANGELOG.md
  tagCommit: string | null; // the commit vX.Y.Z already tags, or null if there's no such tag
  head: string; // the merge commit on main
};

export type TagDecision =
  | { action: "create" | "skip"; tag: string }
  | { action: "fail"; tag: string; problem: string };

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function tagDecision(input: TagInput): TagDecision {
  const tag = `v${input.version}`;

  const section = new RegExp(
    `^## \\[${escapeRegExp(input.version)}\\](?:\\s|$)`,
    "m",
  );
  if (!section.test(input.changelog)) {
    return {
      action: "fail",
      tag,
      problem: `CHANGELOG.md has no "## [${input.version}]" section. The release or hotfix pull request adds it.`,
    };
  }

  if (input.tagCommit === null) return { action: "create", tag };
  if (input.tagCommit === input.head) return { action: "skip", tag };
  return {
    action: "fail",
    tag,
    problem: `${tag} already tags ${input.tagCommit}. A merge into main needs a new version: raise it in package.json and app.json.`,
  };
}

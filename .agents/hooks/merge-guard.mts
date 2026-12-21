// PreToolUse hook for Claude Code and Codex: before an agent's `gh pr merge`, checks the pull
// request with gh. It blocks a merge into main (only people merge into main, ADR 0002), and any
// other merge unless the `check` run succeeded on the pull request's head commit.
// On a paid copy GitHub's rulesets refuse both too; on a private copy on GitHub Free, this hook
// is what stops them. If a lookup fails, it blocks: it can't check the merge.
// Exit 2 blocks the tool call, and stderr tells the agent why.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

type HookInput = { tool_name?: string; tool_input?: { command?: string } };
type Target = { selector?: string; repo?: string };
type PullRequest = { baseRefName: string; headRefOid: string; url: string };

// gh pr merge flags that take a value, so the value isn't taken for the pull request.
const VALUE_FLAGS = new Set([
  "-b",
  "--body",
  "-F",
  "--body-file",
  "-t",
  "--subject",
  "--match-head-commit",
  "-A",
  "--author-email",
  "-R",
  "--repo",
]);

function block(message: string): never {
  console.error(`Blocked: ${message}. Stop and ask the human.`);
  process.exit(2);
}

const unquote = (token: string) => token.replace(/^['"]|['"]$/g, "");

// The pull request and repository a `gh … pr merge …` command names, or null for any other command.
function mergeTarget(part: string): Target | null {
  const match = /\bgh\b(.*?)\bpr\s+merge\b(.*)$/.exec(part);
  if (!match) return null;
  const target: Target = {};
  const repo = /(?:^|\s)(?:-R|--repo)(?:\s+|=)(\S+)/.exec(
    `${match[1] ?? ""} ${match[2] ?? ""}`,
  );
  if (repo?.[1]) target.repo = unquote(repo[1]);
  const tokens = (match[2] ?? "").match(/"[^"]*"|'[^']*'|\S+/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    const token = unquote(tokens[i] ?? "");
    if (VALUE_FLAGS.has(token)) i++;
    else if (token && !token.startsWith("-")) {
      target.selector = token;
      break;
    }
  }
  return target;
}

function gh(args: string[]): string {
  return execFileSync("gh", args, {
    encoding: "utf8",
    timeout: 20_000,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function check(target: Target): void {
  let conclusions: unknown;
  let pr: PullRequest;
  try {
    pr = JSON.parse(
      gh([
        "pr",
        "view",
        ...(target.selector ? [target.selector] : []),
        ...(target.repo ? ["-R", target.repo] : []),
        "--json",
        "baseRefName,headRefOid,url",
      ]),
    ) as PullRequest;
    const repo = /github\.com\/([^/]+\/[^/]+)\/pull\//.exec(pr.url)?.[1];
    if (
      !repo ||
      typeof pr.baseRefName !== "string" ||
      typeof pr.headRefOid !== "string" ||
      !/^[0-9a-f]{7,}$/.test(pr.headRefOid)
    )
      throw new Error("unexpected pull request");
    conclusions = JSON.parse(
      gh([
        "api",
        `repos/${repo}/commits/${pr.headRefOid}/check-runs?check_name=check`,
        "--jq",
        "[.check_runs[].conclusion]",
      ]),
    );
  } catch {
    return block(
      "the merge guard couldn't look up the pull request, so it can't check this merge",
    );
  }
  if (pr.baseRefName === "main")
    block("only people merge into main (ADR 0002)");
  if (!Array.isArray(conclusions) || !conclusions.includes("success"))
    block(`\`check\` hasn't passed on ${pr.headRefOid.slice(0, 7)}`);
}

let input: HookInput;
try {
  input = JSON.parse(readFileSync(0, "utf8")) as HookInput;
} catch {
  block("the merge guard couldn't read its input, so it can't check this call");
}
if (input.tool_name !== "Bash") process.exit(0);
// A backslash at the end of a line continues the command on the next.
const parts = (input.tool_input?.command ?? "")
  .replace(/\\\r?\n/g, " ")
  .split(/[;&|\n]+/)
  .filter((part) => part.trim() !== "");
try {
  for (const part of parts) {
    const target = mergeTarget(part);
    if (!target) continue;
    // Another part could move the head or the base after this check, before the merge runs.
    if (parts.length > 1)
      block(
        "run gh pr merge as a command of its own, so the merge guard checks what it merges",
      );
    check(target);
  }
} catch (error) {
  // block() exits; anything else that throws mustn't let the merge through.
  block(
    `the merge guard failed (${String(error)}), so it can't check this merge`,
  );
}
process.exit(0);

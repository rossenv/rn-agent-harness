// PreToolUse hook for Claude Code and Codex.
// - Rule files (ADR 0002): agents may read them, but their file tools can't change them.
// - Secrets: no reading or editing .env files (.env.example is fine).
// - Commands only a person runs: admin merges and pushing tags (ADR 0001, ADR 0002), and the
//   ways around the pre-push hook and the merge guard: --no-verify, core.hooksPath, .git/config,
//   and merges or branch writes through gh api.
// Exit 2 blocks the tool call, and stderr tells the agent why.
// Bash commands are checked as text, so `sh -c '...'` and flags in any order are caught.
// A shell can still write a rule file (sed -i, echo >): Claude's sandbox, the agents'
// GitHub account and code-owner review catch that (ADR 0002).
import { readFileSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

type HookInput = {
  tool_name?: string;
  cwd?: string;
  tool_input?: { file_path?: string; notebook_path?: string; command?: string };
};

// Paths relative to the repo root. Keep in step with ADR 0002 and .github/CODEOWNERS.
const RULE_FILES: RegExp[] = [
  // Agent instructions and config
  /^AGENTS\.md$/,
  /^CLAUDE\.md$/,
  /^\.claude\//, // .claude/worktrees/ is handled before this check
  /^\.codex\//,
  /^\.agents\//,
  /^\.mcp\.json$/,
  // CI and its checks
  /^\.github\//,
  /^\.githooks\//,
  /^scripts\//,
  // Decisions
  /^docs\/adr\//,
  // Lint, format, test and TypeScript config, and what CI runs
  /^eslint\.config\.js$/,
  /^\.prettierrc\.json$/,
  /^\.prettierignore$/,
  /^tsconfig(\.[\w-]+)?\.json$/,
  /^package\.json$/,
  /^\.nvmrc$/,
  // Editor config
  /^\.vscode\//,
  // Native config
  /^app\.json$/,
];

// Any .env file except .env.example, at any depth.
const SECRET_PATH = /(^|\/)\.env(?!\.example$)(\.[\w-]+)*$/;
// The same, found anywhere in a shell command. Best-effort.
const SECRET_IN_COMMAND =
  /(^|[^\w.-])\.env(?!\.example\b)(\.[\w-]+)*(?![\w.-])/;

// Commands only a person runs. Each is tested against one simple command at a time
// (split on ; & | and newlines), so `echo --admin && git push origin develop` is fine.
const PERSON_ONLY: { pattern: RegExp; why: string }[] = [
  {
    pattern: /\bgh\b.*\bpr\s+merge\b.*\s--admin\b/,
    why: "an admin merge skips the required check and review. A person merges with --admin, if ever",
  },
  {
    // --tags, --follow-tags, refs/tags/, `tag <name>`, or a ref like v1.2.0 (also +v1, :v1)
    pattern:
      /\bgit\b.*\spush\b.*(\s--(tags|follow-tags)\b|refs\/tags\/|\stag\s|\s[+:]?v\d)/,
    why: "pushing a tag starts a release. CI creates v* tags when main is merged (ADR 0001)",
  },
  {
    pattern: /\bgh\b.*\brelease\s+create\b/,
    why: "`gh release create` pushes a tag. CI creates v* tags when main is merged (ADR 0001)",
  },
  // The pre-push hook (.githooks/) keeps direct pushes off develop, main and release/*.
  // On a private copy on GitHub Free it's all there is, so agents can't switch it off.
  {
    pattern: /\bgit\b.*\spush\b.*\s--no-verify\b/,
    why: "--no-verify skips the pre-push hook, which keeps direct pushes off protected branches",
  },
  {
    pattern: /\bcore\.hookspath\b/i,
    why: "core.hooksPath turns the pre-push hook on and off. `npm install` sets it",
  },
  {
    pattern: /\.git\/config\b/,
    why: ".git/config holds core.hooksPath, which turns the pre-push hook on and off",
  },
  {
    pattern:
      /\bgh\b.*\bapi\b.*(pulls\/[^\s/]+\/merge\b|\/merges\b|mergePullRequest)/,
    why: "merge with gh pr merge, which checks the base and check first",
  },
  {
    // A write to a branch: git/refs or the Contents API with a write method or fields
    // (`-f` and friends make gh api send a POST), or a GraphQL ref mutation.
    pattern:
      /^(?=.*\bgh\b.*\bapi\b)(?:(?=.*(?:git\/refs|\/contents\/))(?=.*(?:\s(?:-X|--method)[\s=]*(?:POST|PATCH|PUT|DELETE)\b|\s(?:-f|-F|--field|--raw-field|--input)[\s=]))|(?=.*\b(?:createRef|updateRef|deleteRef|updateRefs|createCommitOnBranch)\b))/,
    why: "a branch changes through a pull request, not through gh api",
  },
];

// Claude's worktree agents work in .claude/worktrees/<name>/, a full copy of the repo.
const WORKTREE = /^\.claude\/worktrees\/[^/]+\//;

const FILE_TOOLS = ["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"];
const WRITE_TOOLS = [
  "Edit",
  "Write",
  "MultiEdit",
  "NotebookEdit",
  "apply_patch",
];

function block(message: string): never {
  console.error(message);
  process.exit(2);
}

function readInput(): HookInput {
  try {
    return JSON.parse(readFileSync(0, "utf8")) as HookInput;
  } catch {
    return block(
      "Blocked: the protect-files hook couldn't read its input, so it can't check this call. Ask the human.",
    );
  }
}

// Codex's apply_patch sends the whole patch in `command`, with one header line per file.
function patchPaths(patch: string): string[] {
  return [
    ...patch.matchAll(
      /^\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/gm,
    ),
  ].map((m) => (m[1] ?? "").trim());
}

// The path relative to the repo root, with "/" separators, or null when it's outside the repo.
function repoPath(target: string, root: string, cwd: string): string | null {
  const absolute = isAbsolute(target) ? target : resolve(cwd, target);
  const rel = relative(root, absolute).split(sep).join("/");
  if (rel === "" || rel.startsWith("../") || rel === ".." || isAbsolute(rel))
    return null;
  return rel.replace(WORKTREE, "");
}

const input = readInput();
const tool = input.tool_name ?? "";
const cwd = input.cwd ?? process.cwd();
const root = process.env.CLAUDE_PROJECT_DIR ?? cwd;
// A backslash at the end of a line continues the command on the next.
const command = (input.tool_input?.command ?? "").replace(/\\\r?\n/g, " ");

if (tool === "Bash") {
  if (SECRET_IN_COMMAND.test(command)) {
    block(
      "Blocked: this command touches a .env file, which holds secrets. Ask the human instead.",
    );
  }
  for (const part of command.split(/[;&|\n]+/)) {
    const rule = PERSON_ONLY.find((r) => r.pattern.test(part));
    if (rule)
      block(
        `Blocked: ${part.trim()}: ${rule.why}. Stop and ask the human to run it.`,
      );
  }
  process.exit(0);
}

if (!FILE_TOOLS.includes(tool) && tool !== "apply_patch") process.exit(0);

const targets =
  tool === "apply_patch"
    ? patchPaths(command)
    : [
        input.tool_input?.file_path ?? input.tool_input?.notebook_path ?? "",
      ].filter(Boolean);

for (const target of targets) {
  const rel = repoPath(target, root, cwd);
  if (SECRET_PATH.test(rel ?? target)) {
    block(
      `Blocked: ${target} is a protected .env file, which holds secrets. Ask the human instead.`,
    );
  }
  if (
    rel !== null &&
    WRITE_TOOLS.includes(tool) &&
    RULE_FILES.some((rule) => rule.test(rel))
  ) {
    block(
      `Blocked: ${rel} is a rule file (instructions, hooks, CI, checks or their config; ADR 0002). ` +
        `Agents read it; people change it. Stop and ask the human, naming the file and the change you'd make.`,
    );
  }
}
process.exit(0);

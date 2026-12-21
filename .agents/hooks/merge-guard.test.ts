// merge-guard.mts, run as Claude Code and Codex run it, with a fake `gh` first on PATH.
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");
const HOOK = resolve(__dirname, "merge-guard.mts");
const HEAD = "0123456789abcdef0123456789abcdef01234567";

// Answers the two lookups the guard makes, and logs every call, one per line.
const FAKE_GH = `#!/usr/bin/env bash
echo "gh $*" >> "$FAKE_LOG"
case "$*" in
  *"pr view"*)
    [ -z "\${FAKE_VIEW_FAIL:-}" ] || { echo "no pull requests found" >&2; exit 1; }
    [ -z "\${FAKE_VIEW_JSON:-}" ] || { printf '%s\\n' "$FAKE_VIEW_JSON"; exit 0; }
    printf '{"baseRefName":"%s","headRefOid":"%s","url":"https://github.com/o/r/pull/12"}\\n' "$FAKE_BASE" "$FAKE_HEAD" ;;
  *"check-runs"*)
    [ -z "\${FAKE_API_FAIL:-}" ] || { echo "HTTP 502" >&2; exit 1; }
    printf '%s\\n' "$FAKE_CONCLUSIONS" ;;
esac
`;

let dir = "";
let log = "";

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "merge-guard-"));
  log = join(dir, "gh.log");
  writeFileSync(join(dir, "gh"), FAKE_GH);
  chmodSync(join(dir, "gh"), 0o755);
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

type Fake = {
  base?: string;
  conclusions?: string;
  viewFails?: boolean;
  apiFails?: boolean;
  viewJson?: string;
};

function guard(command: string, fake: Fake = {}) {
  const result = spawnSync("node", [HOOK], {
    input: JSON.stringify({ tool_name: "Bash", tool_input: { command } }),
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${dir}:${process.env.PATH ?? ""}`,
      FAKE_LOG: log,
      FAKE_BASE: fake.base ?? "develop",
      FAKE_HEAD: HEAD,
      FAKE_CONCLUSIONS: fake.conclusions ?? '["success"]',
      FAKE_VIEW_FAIL: fake.viewFails ? "1" : "",
      FAKE_API_FAIL: fake.apiFails ? "1" : "",
      FAKE_VIEW_JSON: fake.viewJson ?? "",
    },
  });
  return { status: result.status, stderr: result.stderr };
}

const calls = () => {
  try {
    return readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
};

describe("blocks", () => {
  it("a merge into main even when check passed", () => {
    const run = guard("gh pr merge 12 --merge", { base: "main" });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("only people merge into main");
  });

  it.each([['["failure"]'], ["[null]"], ["[]"]])(
    "a merge when check is %s on the head",
    (conclusions) => {
      const run = guard("gh pr merge 12 --merge", { conclusions });
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("`check` hasn't passed on 0123456");
    },
  );

  it("when gh pr view fails", () => {
    const run = guard("gh pr merge 12 --merge", { viewFails: true });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("couldn't look up the pull request");
  });

  it("when the check-runs lookup fails", () => {
    const run = guard("gh pr merge 12 --merge", { apiFails: true });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("couldn't look up the pull request");
  });

  it("a merge inside sh -c", () => {
    const run = guard("sh -c 'gh pr merge 12 --merge'", { base: "main" });
    expect(run.status).toBe(2);
  });

  it.each([
    "git push origin feat/x && gh pr merge 12 --merge",
    "gh api -X PATCH repos/o/r/pulls/12 -f base=main && gh pr merge 12 --merge",
    "gh pr merge 12 --merge; git push origin feat/x",
  ])(
    "a merge that shares its command with another, which could change what it merges: %j",
    (command) => {
      const run = guard(command);
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("a command of its own");
    },
  );

  it("a merge split over lines with a backslash", () => {
    const run = guard("gh pr merge \\\n  12 --merge", { base: "main" });
    expect(run.status).toBe(2);
    expect(calls()[0]).toBe("gh pr view 12 --json baseRefName,headRefOid,url");
  });

  it("when the lookup answers with something unexpected", () => {
    const run = guard("gh pr merge 12 --merge", {
      viewJson:
        '{"baseRefName":"develop","headRefOid":42,"url":"https://github.com/o/r/pull/12"}',
    });
    expect(run.status).toBe(2);
    expect(run.stderr).toContain("merge guard");
  });
});

describe("allows", () => {
  it("a merge into develop when check succeeded on the head", () => {
    expect(guard("gh pr merge 12 --merge").status).toBe(0);
    expect(calls()).toContain(
      `gh api repos/o/r/commits/${HEAD}/check-runs?check_name=check --jq [.check_runs[].conclusion]`,
    );
  });

  it("a merge into release/* when one of the check runs succeeded", () => {
    const run = guard("gh pr merge 12 --merge", {
      base: "release/1.2.0",
      conclusions: '["failure","success"]',
    });
    expect(run.status).toBe(0);
  });

  it.each([
    "gh pr view 12",
    "git push origin feat/x",
    "gh pr list --search merge",
  ])("%j, which isn't a merge, without looking anything up", (command) => {
    expect(guard(command, { base: "main" }).status).toBe(0);
    expect(calls()).toEqual([]);
  });
});

describe("is wired into the agent tools", () => {
  type Hooks = {
    hooks: Record<string, { matcher?: string; hooks: { command: string }[] }[]>;
  };
  const guardCommand = (file: string) => {
    const config = JSON.parse(readFileSync(join(ROOT, file), "utf8")) as Hooks;
    const entry = (config.hooks.PreToolUse ?? []).find((e) =>
      e.hooks.some((h) => h.command.includes("merge-guard.mts")),
    );
    return {
      matcher: entry?.matcher ?? "",
      command:
        entry?.hooks.find((h) => h.command.includes("merge-guard.mts"))
          ?.command ?? "exit 0",
    };
  };

  it.each([".claude/settings.json", ".codex/hooks.json"])(
    "%s runs the guard on Bash calls",
    (file) => {
      const { matcher, command } = guardCommand(file);
      expect(new RegExp(matcher).test("Bash")).toBe(true);
      const run = spawnSync("sh", ["-c", command], {
        cwd: ROOT,
        input: JSON.stringify({
          tool_name: "Bash",
          tool_input: { command: "gh pr merge 12 --merge" },
        }),
        encoding: "utf8",
        env: {
          ...process.env,
          CLAUDE_PROJECT_DIR: ROOT,
          PATH: `${dir}:${process.env.PATH ?? ""}`,
          FAKE_LOG: log,
          FAKE_BASE: "main",
          FAKE_HEAD: HEAD,
          FAKE_CONCLUSIONS: '["success"]',
        },
      });
      expect(run.status).toBe(2);
      expect(run.stderr).toContain("only people merge into main");
    },
  );
});

describe("looks up the pull request the merge names", () => {
  it.each([
    ["gh pr merge 12 --merge", "gh pr view 12 --json"],
    [
      "gh pr merge https://github.com/o/r/pull/12 --merge",
      "gh pr view https://github.com/o/r/pull/12 --json",
    ],
    ["gh pr merge feat/X --merge", "gh pr view feat/X --json"],
    ["gh pr merge --merge", "gh pr view --json"],
    [
      "gh pr merge --merge --subject 'Merge 12 into develop' 12",
      "gh pr view 12 --json",
    ],
    ["gh -R o/r pr merge 12", "gh pr view 12 -R o/r --json"],
    ["gh pr merge 12 --repo=o/r --merge", "gh pr view 12 -R o/r --json"],
  ])("%j", (command, view) => {
    guard(command);
    expect(calls()[0]).toBe(`${view} baseRefName,headRefOid,url`);
  });
});

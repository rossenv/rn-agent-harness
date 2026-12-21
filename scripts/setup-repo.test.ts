// setup-repo.sh, run in a small stand-in for a new copy: a git repository with a bare repository as
// its origin, and fake `gh` and `npx` commands on PATH that log each call. Nothing reaches GitHub.
import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { TEMPLATE_REPO, TEMPLATE_VALUES, type Key } from "./template.ts";

const ROOT = resolve(__dirname, "..");

jest.setTimeout(60_000);

const REPO = "acme/shopping-list";
// What gh prints when GitHub refuses rulesets in a private repository on GitHub Free.
const UPGRADE =
  "gh: Upgrade to GitHub Pro or make this repository public to enable this feature. (HTTP 403)";
const RULESETS = [
  ".github/rulesets/main-people-merge.json",
  ".github/rulesets/protected-branches.json",
  ".github/rulesets/release-tags.json",
  ".github/rulesets/rule-file-review.json",
];

// The template's value for a key, read from scripts/template.ts so that a copy doesn't rewrite it.
const v = (key: Key) =>
  TEMPLATE_VALUES.find((field) => field.key === key)?.value ?? "";

// The template's files the script needs, and a few with the template's values in them.
const COPIED = [
  "scripts/setup-repo.sh",
  "scripts/template.ts",
  "scripts/template-files.ts",
  "scripts/template-values.ts",
  ...RULESETS,
];
const FILES: Record<string, string> = {
  "package.json": `{\n  "name": "${v("appSlug")}",\n  "version": "0.2.0"\n}\n`,
  "package-lock.json":
    `{\n  "name": "${v("appSlug")}",\n  "version": "0.2.0",\n  "packages": {\n` +
    `    "": { "name": "${v("appSlug")}", "version": "0.2.0" }\n  }\n}\n`,
  "app.json": `{ "expo": { "slug": "${v("appSlug")}", "version": "0.2.0", "scheme": "${v("scheme")}" } }\n`,
  "CHANGELOG.md": `# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-01\n\n- (${v("jiraKey")}-9) A release.\n`,
  ".github/CODEOWNERS": `/AGENTS.md @${v("codeOwner")}\n`,
  ".agents/github-identity.sh": `service=${v("keychainService")}\nid=${v("agentId")}+${v("agentLogin")}\n`,
  ".mcp.json": `{ "site": "${v("jiraSite")}" }\n`,
};

// Answers the read calls setup-repo.sh makes, and logs every call, one per line.
const FAKE_GH = `#!/usr/bin/env bash
echo "gh $*" >> "$FAKE_LOG"
case "$*" in
  "repo view --json nameWithOwner --jq .nameWithOwner") echo "$FAKE_REPO" ;;
  "api repos/$FAKE_REPO --jq .permissions.admin") echo "\${FAKE_ADMIN:-true}" ;;
  "api repos/$FAKE_REPO --jq .private") echo "\${FAKE_PRIVATE:-false}" ;;
  "api user --jq .login") echo "\${FAKE_USER:-alice}" ;;
  "api users/nobody-here --jq .id") echo '{"message":"Not Found"}' >&2; exit 1 ;;
  "api users/"*" --jq .id") echo "\${FAKE_AGENT_ID:-987654}" ;;
  "api repos/$FAKE_REPO/branches/main --silent") [ -n "\${FAKE_MAIN:-}" ] || exit 1 ;;
  "api repos/$FAKE_REPO/rulesets --jq .[].name")
    [ "\${FAKE_REFUSE:-}" != get ] || { echo "$FAKE_UPGRADE" >&2; exit 1; }
    printf '%s' "\${FAKE_RULESETS:-}" ;;
  "api -X POST repos/$FAKE_REPO/rulesets "*)
    [ "\${FAKE_REFUSE:-}" != post ] || { echo "$FAKE_UPGRADE" >&2; exit 1; } ;;
esac
`;
// FAKE_PRETTIER_LEAVES puts a template value back in a tracked file after apply.
const FAKE_NPX = `#!/usr/bin/env bash
echo "npx $*" >> "$FAKE_LOG"
[ -z "\${FAKE_PRETTIER_LEAVES:-}" ] || echo "$FAKE_PRETTIER_LEAVES" >> .github/CODEOWNERS
`;

const FLAGS = [
  "--ticket",
  "SHOP-1",
  "--app-slug",
  "shopping-list",
  "--scheme",
  "shoppinglist",
  "--ios-bundle-id",
  "com.acme.shopping-list",
  "--android-package",
  "com.acme.shoppinglist",
  "--agent-login",
  "acme-agents",
  "--jira-site",
  "acme.atlassian.net",
  "--jira-key",
  "SHOP",
];

let dir: string;
let copy: string;
let origin: string;
let log: string;

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const read = (path: string) => readFileSync(join(copy, path), "utf8");
const calls = () => {
  try {
    return readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
};
// The calls that change something on GitHub.
const writes = () => calls().filter((call) => / -X /.test(call));

function setup(args: string[], env: Record<string, string> = {}) {
  const result = spawnSync("bash", ["scripts/setup-repo.sh", ...args], {
    cwd: copy,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${join(dir, "bin")}:${process.env.PATH}`,
      FAKE_LOG: log,
      FAKE_REPO: REPO,
      FAKE_UPGRADE: UPGRADE,
      GIT_AUTHOR_NAME: "Alice",
      GIT_AUTHOR_EMAIL: "alice@example.com",
      GIT_COMMITTER_NAME: "Alice",
      GIT_COMMITTER_EMAIL: "alice@example.com",
      ...env,
    },
  });
  return { status: result.status, out: result.stdout + result.stderr };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "setup-repo-"));
  copy = join(dir, "copy");
  origin = join(dir, "origin.git");
  log = join(dir, "calls.log");

  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin/gh"), FAKE_GH);
  writeFileSync(join(dir, "bin/npx"), FAKE_NPX);
  chmodSync(join(dir, "bin/gh"), 0o755);
  chmodSync(join(dir, "bin/npx"), 0o755);

  for (const path of COPIED)
    cpSync(join(ROOT, path), join(copy, path), { recursive: true });
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(copy, path)), { recursive: true });
    writeFileSync(join(copy, path), text);
  }
  git(dir, "init", "-q", "--bare", "-b", "develop", origin);
  git(copy, "init", "-q", "-b", "develop");
  git(copy, "remote", "add", "origin", origin);
  git(copy, "add", "-A");
  git(
    copy,
    "-c",
    "user.name=Template",
    "-c",
    "user.email=template@example.com",
    "commit",
    "-qm",
    "The template",
  );
  git(copy, "push", "-q", "origin", "develop");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("a full run", () => {
  it("replaces the values, commits, pushes, and sets up GitHub in order", () => {
    const run = setup(FLAGS);
    expect(run.out).toContain("Setting up acme/shopping-list");
    expect(run.status).toBe(0);

    expect(read(".github/CODEOWNERS")).toBe("/AGENTS.md @alice\n");
    expect(read(".agents/github-identity.sh")).toBe(
      "service=shopping-list-gh-agent\nid=987654+acme-agents\n",
    );
    expect(read(".mcp.json")).toContain("acme.atlassian.net");
    expect(read("app.json")).toContain('"scheme": "shoppinglist"');
    expect(read("package.json")).toContain('"version": "0.1.0"');
    expect(read("CHANGELOG.md")).toBe("# Changelog\n\n## [Unreleased]\n");

    const head = git(copy, "rev-parse", "HEAD");
    expect(git(copy, "log", "-1", "--format=%s")).toBe(
      "(SHOP-1): Set up shopping-list from the template",
    );
    expect(git(copy, "status", "--porcelain")).toBe("");
    expect(git(origin, "rev-parse", "develop")).toBe(head);

    expect(calls()).toContain("npx prettier --write --log-level warn .");
    expect(writes()).toEqual([
      `gh api -X PATCH repos/${REPO} --silent -F allow_merge_commit=true -F allow_squash_merge=false -F allow_rebase_merge=false -F is_template=false`,
      `gh api -X POST repos/${REPO}/git/refs --silent -f ref=refs/heads/main -f sha=${head}`,
      `gh api -X PATCH repos/${REPO} --silent -f default_branch=develop`,
      `gh api -X PUT repos/${REPO}/actions/permissions/workflow --silent -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true`,
      ...RULESETS.map(
        (file) =>
          `gh api -X POST repos/${REPO}/rulesets --silent --input ${file}`,
      ),
      `gh api -X PUT repos/${REPO}/collaborators/acme-agents --silent -f permission=push`,
    ]);
  });

  it("takes the code owner from --code-owner instead of the gh login", () => {
    expect(setup([...FLAGS, "--code-owner", "bob"]).status).toBe(0);
    expect(read(".github/CODEOWNERS")).toBe("/AGENTS.md @bob\n");
    expect(calls()).not.toContain("gh api user --jq .login");
  });

  it("leaves main and the rulesets that already exist alone, so it can run again", () => {
    const run = setup(FLAGS, {
      FAKE_MAIN: "yes",
      FAKE_RULESETS: "Rule-file review\nRelease tags (no move or delete)\n",
    });
    expect(run.status).toBe(0);
    expect(run.out).toContain('ruleset "Rule-file review" exists');
    const posts = writes().filter((call) => call.includes(" -X POST "));
    expect(posts).toEqual([
      `gh api -X POST repos/${REPO}/rulesets --silent --input .github/rulesets/main-people-merge.json`,
      `gh api -X POST repos/${REPO}/rulesets --silent --input .github/rulesets/protected-branches.json`,
    ]);
  });
});

describe("a private copy on GitHub Free", () => {
  const rulesetPosts = () =>
    writes().filter((call) => call.includes(`repos/${REPO}/rulesets`));
  const invite = `gh api -X PUT repos/${REPO}/collaborators/acme-agents --silent -f permission=push`;

  it.each([
    ["get", 0],
    ["post", 1],
  ])(
    "skips the rulesets when GitHub refuses the %s, warns, and still invites the agents' account",
    (refuse, posts) => {
      const run = setup(FLAGS, { FAKE_PRIVATE: "true", FAKE_REFUSE: refuse });
      expect(run.status).toBe(0);
      expect(rulesetPosts()).toHaveLength(Number(posts));
      expect(run.out).toContain(
        `GitHub refused the rulesets: ${REPO} is private on GitHub Free. Skipped them all.`,
      );
      expect(run.out).toContain(
        "  - Each teammate runs npm install, which turns the pre-push hook on.",
      );
      expect(writes()).toContain(invite);
    },
  );

  it.each(["get", "post"])(
    "stops on any other refusal of the %s on a private repository",
    (refuse) => {
      const run = setup(FLAGS, {
        FAKE_PRIVATE: "true",
        FAKE_REFUSE: refuse,
        FAKE_UPGRADE: "gh: Resource not accessible by integration (HTTP 403)",
      });
      expect(run.status).not.toBe(0);
      expect(run.out).toContain("Resource not accessible by integration");
      expect(run.out).not.toContain("Skipped them all");
      expect(writes()).not.toContain(invite);
    },
  );

  it("stops on the refusal of the create when the repository is public", () => {
    const run = setup(FLAGS, { FAKE_PRIVATE: "false", FAKE_REFUSE: "post" });
    expect(run.status).not.toBe(0);
    expect(run.out).toContain("Upgrade to GitHub Pro");
    expect(writes()).not.toContain(invite);
  });

  it("stops on the same refusal when the repository is public", () => {
    const run = setup(FLAGS, { FAKE_PRIVATE: "false", FAKE_REFUSE: "get" });
    expect(run.status).not.toBe(0);
    expect(run.out).toContain("Upgrade to GitHub Pro");
    expect(writes()).not.toContain(invite);
  });

  it("creates the rulesets on a run after an upgrade", () => {
    expect(
      setup(FLAGS, { FAKE_PRIVATE: "true", FAKE_REFUSE: "post" }).status,
    ).toBe(0);
    rmSync(log);
    const run = setup(FLAGS, { FAKE_PRIVATE: "true" });
    expect(run.status).toBe(0);
    expect(rulesetPosts()).toHaveLength(RULESETS.length);
    expect(run.out).not.toContain("Skipped them all");
  });

  it("creates all four with no warning on a private repository that accepts them", () => {
    const run = setup(FLAGS, { FAKE_PRIVATE: "true" });
    expect(run.status).toBe(0);
    expect(rulesetPosts()).toHaveLength(RULESETS.length);
    expect(run.out).not.toContain("Skipped them all");
    expect(run.out).not.toContain("npm install");
  });

  it("notes on a dry run that a private repository on GitHub Free would skip them", () => {
    const run = setup([...FLAGS, "--dry-run"], { FAKE_PRIVATE: "true" });
    expect(run.status).toBe(0);
    expect(run.out).toContain(
      "(on GitHub Free, a private repository refuses these, and the run would skip them)",
    );
  });

  it("pushes the setup commit with the pre-push hook on", () => {
    git(copy, "config", "core.hooksPath", join(ROOT, ".githooks"));
    const run = setup(FLAGS);
    expect(run.status).toBe(0);
    expect(git(origin, "rev-parse", "develop")).toBe(
      git(copy, "rev-parse", "HEAD"),
    );
  });
});

describe("a run after one that stopped partway", () => {
  // Every file in the copy's last commit, with its content's hash.
  const tree = () => git(copy, "ls-tree", "-r", "HEAD");
  const SUBJECT = "(SHOP-1): Set up shopping-list from the template";

  function commitAll(message: string) {
    git(copy, "add", "-A");
    git(
      copy,
      "-c",
      "user.name=Alice",
      "-c",
      "user.email=alice@example.com",
      "commit",
      "-qm",
      message,
    );
  }

  // Origin refuses the push, as GitHub does when the login or the network fails.
  function stopAtThePush() {
    const hook = join(origin, "hooks/pre-receive");
    mkdirSync(dirname(hook), { recursive: true });
    writeFileSync(hook, "#!/bin/sh\nexit 1\n");
    chmodSync(hook, 0o755);
    const run = setup(FLAGS);
    expect(run.status).not.toBe(0);
    expect(git(copy, "log", "-1", "--format=%s")).toBe(SUBJECT);
    expect(writes()).toEqual([]);
    rmSync(hook);
    rmSync(log);
  }

  it("pushes the setup commit it already made, and sets up GitHub", () => {
    stopAtThePush();
    const head = git(copy, "rev-parse", "HEAD");

    const run = setup(FLAGS);
    expect(run.out).toContain("already replaced");
    expect(run.status).toBe(0);
    expect(git(copy, "rev-parse", "HEAD")).toBe(head);
    expect(git(copy, "status", "--porcelain")).toBe("");
    expect(git(origin, "rev-parse", "develop")).toBe(head);
    expect(writes()).toHaveLength(9);
    expect(calls()).not.toContainEqual(expect.stringMatching(/^npx /));
  });

  it("carries on from a commit a person made after a stop before the commit", () => {
    const leftover = `Ask @${v("codeOwner")}.\n`;
    expect(setup(FLAGS, { FAKE_PRETTIER_LEAVES: leftover.trim() }).status).toBe(
      1,
    );
    writeFileSync(
      join(copy, ".github/CODEOWNERS"),
      read(".github/CODEOWNERS").replace(leftover, ""),
    );
    commitAll("(SHOP-1): Set up the app");
    const head = git(copy, "rev-parse", "HEAD");

    expect(setup(FLAGS).status).toBe(0);
    expect(git(copy, "rev-parse", "HEAD")).toBe(head);
    expect(git(origin, "rev-parse", "develop")).toBe(head);
    expect(writes()).toHaveLength(9);
  });

  it("keeps the copy's own work since the setup commit", () => {
    expect(setup(FLAGS).status).toBe(0);
    writeFileSync(
      join(copy, "CHANGELOG.md"),
      "# Changelog\n\n## [Unreleased]\n\n- A cart. (SHOP-2)\n",
    );
    commitAll("(SHOP-2): Add a cart");
    const before = tree();

    expect(setup(FLAGS).status).toBe(0);
    expect(tree()).toBe(before);
    expect(git(copy, "log", "-1", "--format=%s")).toBe("(SHOP-2): Add a cart");
  });

  it("stops before pushing when the setup commit still has a template value", () => {
    stopAtThePush();
    const pushed = git(origin, "rev-parse", "develop");
    writeFileSync(join(copy, "notes.md"), `Ask @${v("codeOwner")}.\n`);
    commitAll("(SHOP-1): Add notes");

    const run = setup(FLAGS);
    expect(run.status).toBe(1);
    expect(run.out).toContain("still has the template's values");
    expect(git(origin, "rev-parse", "develop")).toBe(pushed);
    expect(writes()).toEqual([]);
  });

  it("stops when a flag differs from the first run's, and changes nothing", () => {
    stopAtThePush();
    const pushed = git(origin, "rev-parse", "develop");
    const before = tree();

    const run = setup(
      FLAGS.map((arg) => (arg === "acme-agents" ? "other-agents" : arg)),
    );
    expect(run.status).toBe(1);
    expect(run.out).toContain(
      'agentLogin is "acme-agents" there, not "other-agents"',
    );
    expect(tree()).toBe(before);
    expect(git(copy, "status", "--porcelain")).toBe("");
    expect(git(origin, "rev-parse", "develop")).toBe(pushed);
    expect(writes()).toEqual([]);
  });

  it("shows on a dry run that only the push and GitHub are left", () => {
    stopAtThePush();
    const pushed = git(origin, "rev-parse", "develop");

    const run = setup(["--dry-run", ...FLAGS]);
    expect(run.status).toBe(0);
    expect(run.out).not.toContain("would change");
    expect(run.out).not.toContain("would run: git commit");
    expect(run.out).toContain("would run: git push --no-verify origin develop");
    expect(git(origin, "rev-parse", "develop")).toBe(pushed);
    expect(writes()).toEqual([]);
  });
});

describe("a copy that reuses the template's accounts and Jira", () => {
  it("sets up, and passes the check with names built on the template's", () => {
    const slug = `${v("appSlug")}-test`;
    const repo = `${v("codeOwner")}/${slug}`;
    const run = setup(
      [
        "--ticket",
        `${v("jiraKey")}-1`,
        "--app-slug",
        slug,
        "--scheme",
        v("scheme"),
        "--ios-bundle-id",
        `${v("iosBundleId")}-test`,
        "--android-package",
        `${v("androidPackage")}test`,
        "--agent-login",
        v("agentLogin"),
        "--jira-site",
        v("jiraSite"),
        "--jira-key",
        v("jiraKey"),
      ],
      {
        FAKE_REPO: repo,
        FAKE_USER: v("codeOwner"),
        FAKE_AGENT_ID: v("agentId"),
      },
    );
    expect(run.status).toBe(0);
    expect(read(".github/CODEOWNERS")).toBe(FILES[".github/CODEOWNERS"]);
    expect(read(".agents/github-identity.sh")).toBe(
      `service=${slug}-gh-agent\nid=${v("agentId")}+${v("agentLogin")}\n`,
    );
    expect(read("package.json")).toContain(`"name": "${slug}"`);
    // CI runs the same check on the pushed commit.
    expect(git(origin, "rev-parse", "develop")).toBe(
      git(copy, "rev-parse", "HEAD"),
    );
    const check = spawnSync(
      "node",
      [
        "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
        "scripts/template-values.ts",
        "check",
      ],
      {
        cwd: copy,
        encoding: "utf8",
        env: { ...process.env, GITHUB_REPOSITORY: repo },
      },
    );
    expect(check.stdout + check.stderr).toBe("");
    expect(check.status).toBe(0);
  });
});

describe("a dry run", () => {
  it("changes no file, commit or GitHub setting, and shows what it would do", () => {
    const before = git(copy, "rev-parse", "HEAD");
    const run = setup(["--dry-run", ...FLAGS]);
    expect(run.status).toBe(0);
    expect(run.out).toContain("would change .github/CODEOWNERS");
    expect(run.out).toContain("would run: git push --no-verify origin develop");
    expect(run.out).toContain(
      `would run: gh api -X PUT repos/${REPO}/collaborators/acme-agents --silent -f permission=push`,
    );
    expect(run.out).toContain("Done (dry run: nothing changed)");

    for (const [path, text] of Object.entries(FILES))
      expect(read(path)).toBe(text);
    expect(git(copy, "status", "--porcelain")).toBe("");
    expect(git(copy, "rev-parse", "HEAD")).toBe(before);
    expect(git(origin, "rev-parse", "develop")).toBe(before);
    expect(writes()).toEqual([]);
    expect(calls()).not.toContainEqual(expect.stringMatching(/^npx /));
  });
});

describe("refusals", () => {
  const without = (flag: string) => {
    const i = FLAGS.indexOf(flag);
    return [...FLAGS.slice(0, i), ...FLAGS.slice(i + 2)];
  };
  const withValue = (flag: string, value: string) =>
    FLAGS.map((arg, i) => (FLAGS[i - 1] === flag ? value : arg));

  it.each([
    ["a missing flag", without("--jira-key"), {}, "--jira-key is missing"],
    [
      "a malformed ticket",
      withValue("--ticket", "shop-1"),
      {},
      "isn't a ticket ID",
    ],
    ["an unknown flag", [...FLAGS, "--colour", "red"], {}, "Turns a new copy"],
    [
      "the template itself",
      FLAGS,
      { FAKE_REPO: TEMPLATE_REPO },
      "githubRepo is the template's own repository",
    ],
    [
      "a gh login that isn't an admin",
      FLAGS,
      { FAKE_ADMIN: "false" },
      "must be logged in as an admin",
    ],
    [
      "an agents' account GitHub doesn't know",
      withValue("--agent-login", "nobody-here"),
      {},
      'GitHub has no account "nobody-here"',
    ],
  ])("stops on %s and changes nothing", (_name, args, env, message) => {
    const before = git(copy, "rev-parse", "HEAD");
    const run = setup(args, env);
    expect(run.status).not.toBe(0);
    expect(run.out).toContain(message);
    for (const [path, text] of Object.entries(FILES))
      expect(read(path)).toBe(text);
    expect(git(copy, "rev-parse", "HEAD")).toBe(before);
    expect(writes()).toEqual([]);
  });

  it("stops before committing or pushing when a template value is left after apply", () => {
    const before = git(copy, "rev-parse", "HEAD");
    const run = setup(FLAGS, {
      FAKE_PRETTIER_LEAVES: `Ask @${v("codeOwner")}.`,
    });
    expect(run.status).toBe(1);
    expect(run.out).toContain("still has the template's values");
    expect(run.out).toContain(
      `.github/CODEOWNERS:2: "${v("codeOwner")}" (codeOwner)`,
    );
    expect(git(copy, "rev-parse", "HEAD")).toBe(before);
    expect(git(origin, "rev-parse", "develop")).toBe(before);
    expect(writes()).toEqual([]);
  });

  it("stops on a branch other than develop", () => {
    git(copy, "switch", "-q", "-c", "feat/SHOP-2-other");
    const run = setup(FLAGS);
    expect(run.status).toBe(1);
    expect(run.out).toContain("Run it on develop.");
    expect(calls()).toEqual([]);
  });

  it("stops with uncommitted changes", () => {
    writeFileSync(join(copy, "notes.txt"), "draft\n");
    const run = setup(FLAGS);
    expect(run.status).toBe(1);
    expect(run.out).toContain("Commit or stash your changes first.");
    expect(calls()).toEqual([]);
  });
});

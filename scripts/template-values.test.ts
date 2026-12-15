import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { TEMPLATE_REPO, TEMPLATE_VALUES, type Key } from "./template.ts";

const CLI = resolve(__dirname, "template-values.ts");

jest.setTimeout(30_000);

// A copy's values, as setup-repo.sh passes them.
const COPY_ARGS = [
  ["--githubRepo", "acme/shopping-list"],
  ["--codeOwner", "alice"],
  ["--agentLogin", "acme-agents"],
  ["--agentId", "987654"],
  ["--keychainService", "acme-keychain"],
  ["--jiraSite", "acme.atlassian.net"],
  ["--jiraKey", "SHOP"],
  ["--iosBundleId", "com.acme.shopping-list"],
  ["--androidPackage", "com.acme.shoppinglist"],
  ["--scheme", "shoppinglist"],
  ["--appSlug", "shopping-list"],
].flat();

// The template's value for a key. The fixture reads them from scripts/template.ts, which apply
// leaves alone: written out here, apply would rewrite them in a copy and break these tests there.
const v = (key: Key) =>
  TEMPLATE_VALUES.find((field) => field.key === key)?.value ?? "";

// A copy that reuses the template's accounts and Jira, and builds its names on the template's.
const reuseArgs = () =>
  [
    ["--githubRepo", `${v("codeOwner")}/${v("appSlug")}-test`],
    ["--codeOwner", v("codeOwner")],
    ["--agentLogin", v("agentLogin")],
    ["--agentId", v("agentId")],
    ["--keychainService", `${v("appSlug")}-test-gh-agent`],
    ["--jiraSite", v("jiraSite")],
    ["--jiraKey", v("jiraKey")],
    ["--iosBundleId", `${v("iosBundleId")}-test`],
    ["--androidPackage", `${v("androidPackage")}test`],
    ["--scheme", v("scheme")],
    ["--appSlug", `${v("appSlug")}-test`],
  ].flat();

const RECORD = "scripts/template-copy.json";

// A small stand-in for a fresh copy: the files apply treats specially, with the template's values.
const FILES: Record<string, string> = {
  "package.json": `{\n  "name": "${v("appSlug")}",\n  "version": "0.2.0"\n}\n`,
  "package-lock.json":
    `{\n  "name": "${v("appSlug")}",\n  "version": "0.2.0",\n  "packages": {\n` +
    `    "": { "name": "${v("appSlug")}", "version": "0.2.0" },\n` +
    '    "node_modules/a": { "version": "4.5.6" }\n  }\n}\n',
  "app.json": `{ "expo": { "slug": "${v("appSlug")}", "version": "0.2.0", "ios": { "bundleIdentifier": "${v("iosBundleId")}" } } }\n`,
  "CHANGELOG.md": `# Changelog\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-01\n\n- (${v("jiraKey")}-9) A release.\n`,
  "docs/build-plan.md": `The template's plan, by ${v("codeOwner")}.\n`,
  "scripts/template.ts": `The table: ${v("codeOwner")}, ${v("agentLogin")}, ${v("jiraKey")}.\n`,
  ".github/CODEOWNERS": `/AGENTS.md @${v("codeOwner")}\n`,
};

let root: string;

function cli(args: string[], repo = "acme/shopping-list") {
  const result = spawnSync(
    "node",
    ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", CLI, ...args],
    {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, GITHUB_REPOSITORY: repo },
    },
  );
  return { status: result.status, out: result.stdout + result.stderr };
}

const read = (path: string) => readFileSync(join(root, path), "utf8");

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "template-values-"));
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  execFileSync("git", ["init", "-q"], { cwd: root });
  execFileSync("git", ["add", "-A"], { cwd: root });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("check", () => {
  it("passes in the template itself", () => {
    const run = cli(["check"], TEMPLATE_REPO);
    expect(run.status).toBe(0);
    expect(run.out).toContain("This is the template");
  });

  it("fails in a copy that still has the template's values, and names them", () => {
    const run = cli(["check"]);
    expect(run.status).toBe(1);
    expect(run.out).toContain("scripts/setup-repo.sh");
    expect(run.out).toContain(
      `.github/CODEOWNERS:1: "${v("codeOwner")}" (codeOwner)`,
    );
    expect(run.out).not.toContain("scripts/template.ts");
  });

  it("passes in a copy once apply has run", () => {
    expect(cli(["apply", ...COPY_ARGS]).status).toBe(0);
    const run = cli(["check"]);
    expect(run.out).toBe("");
    expect(run.status).toBe(0);
  });

  it("passes in a copy that reuses the template's accounts and builds names on its own", () => {
    const repo = `${v("codeOwner")}/${v("appSlug")}-test`;
    expect(cli(["apply", ...reuseArgs()], repo).status).toBe(0);
    expect(read(".github/CODEOWNERS")).toBe(FILES[".github/CODEOWNERS"]);
    const run = cli(["check"], repo);
    expect(run.out).toBe("");
    expect(run.status).toBe(0);
  });

  it("still fails on a template value the copy didn't choose", () => {
    cli(["apply", ...COPY_ARGS]);
    writeFileSync(
      join(root, ".github/CODEOWNERS"),
      `/AGENTS.md @alice\n/app.json @${v("codeOwner")}\n`,
    );
    const run = cli(["check"]);
    expect(run.status).toBe(1);
    expect(run.out).toContain(
      `.github/CODEOWNERS:2: "${v("codeOwner")}" (codeOwner)`,
    );
  });

  it("fails, naming the file, when the copy's record of its values is broken", () => {
    cli(["apply", ...COPY_ARGS]);
    writeFileSync(join(root, RECORD), "{\n");
    const run = cli(["check"]);
    expect(run.status).toBe(1);
    expect(run.out).toContain(RECORD);
  });
});

describe("apply", () => {
  it("replaces the values, and leaves the template's table alone", () => {
    expect(cli(["apply", ...COPY_ARGS]).status).toBe(0);
    expect(read(".github/CODEOWNERS")).toBe("/AGENTS.md @alice\n");
    expect(read("app.json")).toContain(
      '"bundleIdentifier": "com.acme.shopping-list"',
    );
    expect(read("scripts/template.ts")).toBe(FILES["scripts/template.ts"]);
  });

  it("starts the copy at 0.1.0 with an empty changelog", () => {
    cli(["apply", ...COPY_ARGS]);
    expect(read("package.json")).toBe(
      '{\n  "name": "shopping-list",\n  "version": "0.1.0"\n}\n',
    );
    expect(read("app.json")).toContain('"version": "0.1.0"');
    const lock = JSON.parse(read("package-lock.json"));
    expect(lock.version).toBe("0.1.0");
    expect(lock.packages[""].version).toBe("0.1.0");
    expect(lock.packages["node_modules/a"].version).toBe("4.5.6");
    expect(read("CHANGELOG.md")).toBe("# Changelog\n\n## [Unreleased]\n");
  });

  it("records the copy's values, for the check", () => {
    const run = cli(["apply", ...COPY_ARGS]);
    expect(run.out).toContain(`wrote ${RECORD}`);
    const expected = Object.fromEntries(
      COPY_ARGS.flatMap((arg, i) =>
        i % 2 === 0 ? [[arg.slice(2), COPY_ARGS[i + 1]]] : [],
      ),
    );
    expect(JSON.parse(read(RECORD))).toEqual(expected);
  });

  it("removes the template's build plan", () => {
    const run = cli(["apply", ...COPY_ARGS]);
    expect(run.out).toContain("removed docs/build-plan.md");
    expect(existsSync(join(root, "docs/build-plan.md"))).toBe(false);
  });

  it("changes nothing on a dry run, but says what it would change", () => {
    const run = cli(["apply", "--dry-run", ...COPY_ARGS]);
    expect(run.status).toBe(0);
    expect(run.out).toContain("would change .github/CODEOWNERS");
    expect(run.out).toContain("would remove docs/build-plan.md");
    expect(run.out).toContain(`would write ${RECORD}`);
    expect(existsSync(join(root, RECORD))).toBe(false);
    for (const [path, text] of Object.entries(FILES))
      expect(read(path)).toBe(text);
  });

  // Names built on the template's still contain its values, so a second pass would replace them again.
  it.each([
    ["apply", []],
    ["a dry run", ["--dry-run"]],
  ])("changes nothing when it has already run: %s", (_name, flags) => {
    const repo = `${v("codeOwner")}/${v("appSlug")}-test`;
    expect(cli(["apply", ...reuseArgs()], repo).status).toBe(0);
    const changelog = "# Changelog\n\n## [0.4.0] - 2027-01-01\n\n- A cart.\n";
    writeFileSync(join(root, "CHANGELOG.md"), changelog);
    const paths = [...Object.keys(FILES), RECORD].filter((path) =>
      existsSync(join(root, path)),
    );
    const before = paths.map(read);

    const run = cli(["apply", ...flags, ...reuseArgs()], repo);
    expect(run.status).toBe(0);
    expect(run.out).toContain("already replaced");
    expect(run.out).not.toMatch(/changed |would |wrote |removed /);
    expect(paths.map(read)).toEqual(before);
  });

  it("refuses other values once it has run, names each, and changes nothing", () => {
    cli(["apply", ...COPY_ARGS]);
    const before = [read("package.json"), read(RECORD)];
    const run = cli([
      "apply",
      ...COPY_ARGS.map((arg) =>
        arg === "alice" ? "bob" : arg === "SHOP" ? "STORE" : arg,
      ),
    ]);
    expect(run.status).toBe(1);
    expect(run.out).toContain(RECORD);
    expect(run.out).toContain('codeOwner is "alice" there, not "bob"');
    expect(run.out).toContain('jiraKey is "SHOP" there, not "STORE"');
    expect(run.out).not.toContain("agentLogin is");
    expect([read("package.json"), read(RECORD)]).toEqual(before);
  });

  it("refuses to run over a broken record, and changes nothing", () => {
    writeFileSync(join(root, RECORD), "{ not json");
    const run = cli(["apply", ...COPY_ARGS]);
    expect(run.status).toBe(1);
    expect(run.out).toContain(`${RECORD} isn't valid JSON`);
    expect(read("package.json")).toBe(FILES["package.json"]);
    expect(read(RECORD)).toBe("{ not json");
  });

  it("refuses bad values and changes nothing", () => {
    const run = cli(["apply", "--githubRepo", "acme"]);
    expect(run.status).toBe(1);
    expect(run.out).toContain("githubRepo");
    expect(run.out).toContain("appSlug is missing");
    for (const [path, text] of Object.entries(FILES))
      expect(read(path)).toBe(text);
  });
});

describe("arguments", () => {
  const unchanged = () => {
    for (const [path, text] of Object.entries(FILES))
      expect(read(path)).toBe(text);
  };

  it.each([
    ["no command", []],
    ["an unknown command", ["fix"]],
    ["check with an argument", ["check", "--dry-run"]],
  ])("shows the usage and fails for %s", (_name, args) => {
    const run = cli(args);
    expect(run.status).toBe(1);
    expect(run.out).toContain(
      "Usage: template-values.ts check | apply [--dry-run] --<key> <value> ...",
    );
    unchanged();
  });

  it("refuses a key without --, and changes nothing", () => {
    const args = [...COPY_ARGS];
    args[0] = "githubRepo";
    const run = cli(["apply", ...args]);
    expect(run.status).toBe(1);
    expect(run.out).toContain('Expected --<key> <value>, got "githubRepo".');
    unchanged();
  });

  it("refuses a last key with no value, and changes nothing", () => {
    const run = cli(["apply", ...COPY_ARGS, "--extra"]);
    expect(run.status).toBe(1);
    expect(run.out).toContain('Expected --<key> <value>, got "--extra".');
    unchanged();
  });

  it("refuses --dry-run anywhere but first, rather than write the files", () => {
    const run = cli(["apply", ...COPY_ARGS, "--dry-run"]);
    expect(run.status).toBe(1);
    expect(run.out).toContain('got "--dry-run"');
    unchanged();
  });
});

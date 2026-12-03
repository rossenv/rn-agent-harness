import { resolve } from "node:path";

import { trackedTextFiles } from "./template-files.ts";
import {
  applyValues,
  findTemplateValues,
  freshChangelog,
  resetVersion,
  isTemplateRepo,
  repoFromRemote,
  SKIPPED_FILES,
  TEMPLATE_REPO,
  TEMPLATE_VALUES,
  validateValues,
  type Values,
} from "./template.ts";

const REPO = resolve(__dirname, "..");

// A copy's values, all different from the template's.
const COPY: Values = {
  githubRepo: "acme/shopping-list",
  codeOwner: "alice",
  agentLogin: "acme-agents",
  agentId: "987654",
  keychainService: "acme-keychain",
  jiraSite: "acme.atlassian.net",
  jiraKey: "SHOP",
  iosBundleId: "com.acme.shopping-list",
  androidPackage: "com.acme.shoppinglist",
  scheme: "shoppinglist",
  appSlug: "shopping-list",
};

describe("isTemplateRepo", () => {
  it("is true only for the template itself, in any letter case", () => {
    expect(isTemplateRepo(TEMPLATE_REPO)).toBe(true);
    expect(isTemplateRepo(TEMPLATE_REPO.toUpperCase())).toBe(true);
    expect(isTemplateRepo("acme/shopping-list")).toBe(false);
    expect(isTemplateRepo(`${TEMPLATE_REPO}-copy`)).toBe(false);
    expect(isTemplateRepo("")).toBe(false);
  });
});

describe("repoFromRemote", () => {
  it.each([
    ["https://github.com/acme/shopping-list.git", "acme/shopping-list"],
    ["https://github.com/acme/shopping-list", "acme/shopping-list"],
    ["git@github.com:acme/shopping-list.git", "acme/shopping-list"],
    ["ssh://git@github.com/acme/shopping-list.git", "acme/shopping-list"],
  ])("reads %s", (url, repo) => {
    expect(repoFromRemote(url)).toBe(repo);
  });

  it("gives an empty name for a remote that isn't on GitHub", () => {
    expect(repoFromRemote("/Users/alice/shopping-list")).toBe("");
  });
});

describe("applyValues", () => {
  it("replaces each template value with the copy's", () => {
    for (const { key, value } of TEMPLATE_VALUES) {
      expect(applyValues(`a ${value} b`, COPY)).toBe(`a ${COPY[key]} b`);
    }
  });

  it("replaces a longer value whole, not the shorter value inside it", () => {
    const text = `appId: com.anonymous.rn-agent-harness\nname: rn-agent-harness`;
    expect(applyValues(text, COPY)).toBe(
      "appId: com.acme.shopping-list\nname: shopping-list",
    );
  });

  it("doesn't replace a value again once it's replaced", () => {
    // "rossenv" is replaced after the app slug, so a second pass would turn this into "alice-app".
    const values = { ...COPY, appSlug: "rossenv-app" };
    expect(applyValues("rn-agent-harness", values)).toBe("rossenv-app");
  });

  it("leaves a value that is only part of a longer word", () => {
    expect(applyValues("RNAHX and xrossenv", COPY)).toBe("RNAHX and xrossenv");
  });

  it("keeps ticket numbers and the agents' no-reply address together", () => {
    expect(
      applyValues(
        "(RNAH-9): Fix it, by 361872766+CodyKnox@users.noreply.github.com",
        COPY,
      ),
    ).toBe("(SHOP-9): Fix it, by 987654+acme-agents@users.noreply.github.com");
  });
});

describe("findTemplateValues", () => {
  it("names the file, line and value of each one left", () => {
    const problems = findTemplateValues([
      { path: "app.json", text: '{\n  "slug": "rn-agent-harness"\n}\n' },
      { path: "README.md", text: "Ask @rossenv about RNAH-3.\n" },
    ]);
    expect(problems).toEqual([
      'app.json:2: "rn-agent-harness" (appSlug)',
      'README.md:1: "rossenv" (codeOwner)',
      'README.md:1: "RNAH" (jiraKey)',
    ]);
  });

  it("finds nothing in a file with the copy's values", () => {
    expect(
      findTemplateValues([
        { path: "app.json", text: applyValues("rn-agent-harness", COPY) },
      ]),
    ).toEqual([]);
  });

  describe("with the copy's own values", () => {
    const reusing = {
      codeOwner: "rossenv",
      agentLogin: "CodyKnox",
      appSlug: "rn-agent-harness-test",
      keychainService: "rn-agent-harness-test-gh-agent",
    };

    it("accepts a template value the copy chose, or one inside a name the copy chose", () => {
      const text =
        "@rossenv and CodyKnox own rn-agent-harness-test, in rn-agent-harness-test-gh-agent.";
      expect(findTemplateValues([{ path: "a.md", text }], reusing)).toEqual([]);
    });

    it("still finds a template value outside the copy's own values", () => {
      expect(
        findTemplateValues(
          [
            {
              path: "a.md",
              text: "rn-agent-harness-test, not rn-agent-harness",
            },
          ],
          reusing,
        ),
      ).toEqual(['a.md:1: "rn-agent-harness" (appSlug)']);
    });

    it("doesn't let a shorter copy value hide the template value around it", () => {
      expect(
        findTemplateValues([{ path: "a.md", text: "name: rn-agent-harness" }], {
          appSlug: "agent",
        }),
      ).toEqual(['a.md:1: "rn-agent-harness" (appSlug)']);
    });
  });

  it("skips exactly the two files that must hold the template's values", () => {
    expect(SKIPPED_FILES).toEqual([
      "scripts/template.ts",
      "scripts/template.test.ts",
    ]);
    expect(
      findTemplateValues(
        SKIPPED_FILES.map((path) => ({ path, text: "rossenv RNAH" })),
      ),
    ).toEqual([]);
  });
});

describe("validateValues", () => {
  it("accepts a complete, well-formed set", () => {
    expect(validateValues(COPY)).toEqual([]);
  });

  it("treats an empty value as missing", () => {
    expect(validateValues({ ...COPY, scheme: "" })).toEqual([
      'scheme is missing, for example "shoppinglist".',
    ]);
  });

  it("names each missing value", () => {
    const { jiraKey: _key, ...rest } = COPY;
    expect(validateValues(rest)).toEqual([expect.stringContaining("jiraKey")]);
  });

  it.each([
    ["githubRepo", "shopping-list"],
    ["codeOwner", "@alice"],
    ["agentLogin", "acme agents"],
    ["agentId", "12a"],
    ["keychainService", "shopping list"],
    ["jiraSite", "https://acme.atlassian.net"],
    ["jiraKey", "shop"],
    ["iosBundleId", "shopping-list"],
    ["androidPackage", "com.acme.shopping-list"],
    ["scheme", "Shopping-List"],
    ["appSlug", "Shopping List"],
  ] as const)("rejects a malformed %s", (key, bad) => {
    expect(validateValues({ ...COPY, [key]: bad })).toEqual([
      expect.stringContaining(key),
    ]);
  });

  it("accepts the template's own values, so a copy can reuse its accounts and Jira", () => {
    const reused = Object.fromEntries(
      TEMPLATE_VALUES.map(({ key, value }) => [key, value]),
    );
    expect(
      validateValues({ ...reused, githubRepo: "rossenv/rn-agent-harnes-test" }),
    ).toEqual([]);
  });

  it("refuses the template's own repository, so setup never rewrites the template", () => {
    expect(validateValues({ ...COPY, githubRepo: TEMPLATE_REPO })).toEqual([
      expect.stringContaining("githubRepo"),
    ]);
  });
});

describe("freshChangelog", () => {
  const changelog = [
    "# Changelog",
    "",
    "Intro to the format.",
    "",
    "## [Unreleased]",
    "",
    "### Added",
    "",
    "- Something new.",
    "",
    "## [0.1.0] - 2026-12-01",
    "",
    "- The first release.",
    "",
  ].join("\n");

  it("keeps the intro and an empty [Unreleased], and drops every release", () => {
    expect(freshChangelog(changelog)).toBe(
      "# Changelog\n\nIntro to the format.\n\n## [Unreleased]\n",
    );
  });

  it("refuses a changelog without an [Unreleased] heading", () => {
    expect(() => freshChangelog("# Changelog\n")).toThrow("[Unreleased]");
  });
});

describe("resetVersion", () => {
  it("sets the first `count` versions to 0.1.0 and leaves the rest", () => {
    const lock =
      '{\n  "version": "0.2.0",\n  "packages": {\n    "": { "version": "0.2.0" },\n' +
      '    "node_modules/a": { "version": "4.5.6" }\n  }\n}\n';
    expect(resetVersion(lock, 2)).toBe(
      '{\n  "version": "0.1.0",\n  "packages": {\n    "": { "version": "0.1.0" },\n' +
        '    "node_modules/a": { "version": "4.5.6" }\n  }\n}\n',
    );
  });

  it("refuses a file with fewer versions than expected", () => {
    expect(() => resetVersion('{ "version": "1.0.0" }', 2)).toThrow("version");
  });
});

describe("this repository", () => {
  // The files setup-repo.sh rewrites, read the same way.
  const files = trackedTextFiles(REPO);

  it("has no template value left once the copy's values are applied", () => {
    const copied = files.map(({ path, text }) => ({
      path,
      text: applyValues(text, COPY),
    }));
    expect(findTemplateValues(copied)).toEqual([]);
  });

  // findTemplateValues shares applyValues' pattern, so this looks for what that pattern misses:
  // another letter case or spelling of a template value.
  it("has no other spelling of a template value left once applied", () => {
    const stems =
      /rossenv|cody ?knox|361872766|rn[-_ ]?agent[-_ ]?harness|anonymous|rnah/i;
    const left = files.flatMap(({ path, text }) =>
      SKIPPED_FILES.includes(path)
        ? []
        : applyValues(text, COPY)
            .split("\n")
            .filter((line) => stems.test(line))
            .map((line) => `${path}: ${line.trim()}`),
    );
    // A lowercase ticket key, kept on purpose as a commit message the rules reject.
    expect(left).toEqual([
      expect.stringMatching(/^scripts\/git-rules\.test\.ts: .*"\(rnah-9\): /),
    ]);
  });
});

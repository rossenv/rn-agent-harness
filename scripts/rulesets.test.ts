// The rulesets setup-repo.sh creates in a new copy. GitHub only reads them when someone runs setup,
// so these tests catch a broken or drifted file before then. Only GitHub itself can say whether a
// file matches this repository's live rulesets: compare by hand after changing them (agent-playbook).
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const ROOT = resolve(__dirname, "..");
const DIR = resolve(ROOT, ".github/rulesets");

type Rule = { type: string; parameters?: Record<string, unknown> };
type Ruleset = {
  name: string;
  target: string;
  enforcement: string;
  conditions: { ref_name: { include: string[]; exclude: string[] } };
  rules: Rule[];
  bypass_actors: {
    actor_id: number;
    actor_type: string;
    bypass_mode: string;
  }[];
};

const read = (file: string): Ruleset =>
  JSON.parse(readFileSync(resolve(DIR, file), "utf8"));
const rule = (ruleset: Ruleset, type: string) =>
  ruleset.rules.find((r) => r.type === type);

const PROTECTED = [
  "refs/heads/develop",
  "refs/heads/main",
  "refs/heads/release/*",
];
// The repository admin role, the only one that may bypass, and only through a pull request.
const ADMIN = {
  actor_id: 5,
  actor_type: "RepositoryRole",
  bypass_mode: "pull_request",
};

it("has exactly the four rulesets", () => {
  expect(readdirSync(DIR).sort()).toEqual([
    "main-people-merge.json",
    "protected-branches.json",
    "release-tags.json",
    "rule-file-review.json",
  ]);
});

describe.each(readdirSync(DIR))("%s", (file) => {
  it("has only the fields GitHub accepts when creating a ruleset", () => {
    // An export also has id, source, _links and the like, which the create call refuses.
    expect(Object.keys(read(file)).sort()).toEqual([
      "bypass_actors",
      "conditions",
      "enforcement",
      "name",
      "rules",
      "target",
    ]);
  });

  it("is active and names the refs it covers", () => {
    const ruleset = read(file);
    expect(ruleset.enforcement).toBe("active");
    expect(ruleset.conditions.ref_name.include.length).toBeGreaterThan(0);
    // A ref in exclude would quietly drop the protection from it.
    expect(ruleset.conditions.ref_name.exclude).toEqual([]);
    for (const ref of ruleset.conditions.ref_name.include)
      expect(ref).toMatch(/^refs\/(heads|tags)\//);
  });

  it("is listed by name in docs/setup.md, which tells you to check it", () => {
    const setup = readFileSync(resolve(ROOT, "docs/setup.md"), "utf8");
    expect(setup).toContain(`"${read(file).name}"`);
  });
});

describe("the rules docs/process.md describes", () => {
  it("protects develop, main and release branches with merge-only PRs and the check job", () => {
    const ruleset = read("protected-branches.json");
    expect(ruleset.target).toBe("branch");
    expect(ruleset.conditions.ref_name.include).toEqual(PROTECTED);
    expect(ruleset.rules.map((r) => r.type).sort()).toEqual([
      "deletion",
      "non_fast_forward",
      "pull_request",
      "required_status_checks",
    ]);
    expect(rule(ruleset, "pull_request")?.parameters).toMatchObject({
      allowed_merge_methods: ["merge"],
    });
    expect(rule(ruleset, "required_status_checks")?.parameters).toMatchObject({
      required_status_checks: [
        expect.objectContaining({ context: "check", integration_id: 15368 }),
      ],
    });
    expect(ruleset.bypass_actors).toEqual([]);
  });

  it("needs a code owner's approval on the same branches, which only an admin can bypass", () => {
    const ruleset = read("rule-file-review.json");
    expect(ruleset.conditions.ref_name.include).toEqual(PROTECTED);
    expect(ruleset.rules.map((r) => r.type)).toEqual(["pull_request"]);
    expect(rule(ruleset, "pull_request")?.parameters).toMatchObject({
      require_code_owner_review: true,
      dismiss_stale_reviews_on_push: true,
      allowed_merge_methods: ["merge"],
    });
    expect(ruleset.bypass_actors).toEqual([ADMIN]);
  });

  it("lets only an admin update main", () => {
    const ruleset = read("main-people-merge.json");
    expect(ruleset.conditions.ref_name.include).toEqual(["refs/heads/main"]);
    expect(ruleset.rules).toEqual([{ type: "update" }]);
    expect(ruleset.bypass_actors).toEqual([ADMIN]);
  });

  it("stops anyone moving or deleting a release tag", () => {
    const ruleset = read("release-tags.json");
    expect(ruleset.target).toBe("tag");
    expect(ruleset.conditions.ref_name.include).toEqual(["refs/tags/v*"]);
    expect(ruleset.rules.map((r) => r.type).sort()).toEqual([
      "deletion",
      "update",
    ]);
    expect(ruleset.bypass_actors).toEqual([]);
  });
});

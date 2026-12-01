// The chain that back-merges follow, from docs/process.md ("Passing changes forward"):
//   main → each open release branch, oldest first → develop
// A pure function; the CLI that feeds it the open release branches is scripts/next-in-chain.ts.

const RELEASE = /^release\/v([0-9]+)\.([0-9]+)\.([0-9]+)$/;

type Version = [number, number, number];

function releaseVersion(branch: string): Version | null {
  const match = RELEASE.exec(branch);
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

// The release branches still open, out of every branch name. A release branch that main already
// contains has been released, so it leaves the chain even if nobody deleted it.
export function openReleases(
  branches: string[],
  isMergedIntoMain: (branch: string) => boolean,
): string[] {
  return branches.filter(
    (branch) => releaseVersion(branch) !== null && !isMergedIntoMain(branch),
  );
}

// The branch that a back-merge from `source` goes into, or null when `source` isn't in the
// chain or is its end (develop). `openReleases` lists the release branches not yet merged into main.
export function nextInChain(
  source: string,
  openReleases: string[],
): string | null {
  const from: Version | null =
    source === "main" ? [-1, -1, -1] : releaseVersion(source);
  if (!from) return null;

  const newer = openReleases
    .map((branch) => ({ branch, version: releaseVersion(branch) }))
    .filter(
      (release): release is { branch: string; version: Version } =>
        release.version !== null && compareVersions(release.version, from) > 0,
    )
    .sort((a, b) => compareVersions(a.version, b.version));

  return newer[0]?.branch ?? "develop";
}

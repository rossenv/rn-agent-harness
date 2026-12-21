#!/usr/bin/env bash
# Turns a new copy of the template into your app's repository. docs/setup.md says when to run it.
# A person runs it once, from the copy's root, on `develop`, logged in to gh as a repository admin.
# If it stops partway, run it again with the same flags: it does only what is left.
#
#   scripts/setup-repo.sh --ticket SHOP-1 --app-slug shopping-list --scheme shoppinglist \
#     --ios-bundle-id com.acme.shopping-list --android-package com.acme.shoppinglist \
#     --agent-login acme-agents --jira-site acme.atlassian.net --jira-key SHOP [--code-owner alice] [--dry-run]
#
# 1. Replaces the template's values in every tracked file (scripts/template-values.ts), starts a
#    fresh CHANGELOG.md at 0.1.0, and commits and pushes that to `develop`.
# 2. Sets up GitHub: merge commits only, `main`, `develop` as the default branch, Actions allowed to
#    open pull requests, the rulesets in .github/rulesets/, and the agents' account invited with Write.
#    A private repository on GitHub Free refuses rulesets: then it skips them and says what that leaves.
# --dry-run changes nothing: it shows the files it would change and the commands it would run.
set -euo pipefail

usage() {
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
  exit 1
}

dry_run=false
ticket="" app_slug="" scheme="" ios_bundle_id="" android_package=""
agent_login="" jira_site="" jira_key="" code_owner=""
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry_run=true; shift; continue ;;
    --ticket) ticket="${2:-}" ;;
    --app-slug) app_slug="${2:-}" ;;
    --scheme) scheme="${2:-}" ;;
    --ios-bundle-id) ios_bundle_id="${2:-}" ;;
    --android-package) android_package="${2:-}" ;;
    --agent-login) agent_login="${2:-}" ;;
    --jira-site) jira_site="${2:-}" ;;
    --jira-key) jira_key="${2:-}" ;;
    --code-owner) code_owner="${2:-}" ;;
    *) usage ;;
  esac
  shift 2
done

fail() {
  echo "setup-repo: $*" >&2
  exit 1
}

# Runs a command, or in a dry run only shows it.
run() {
  if $dry_run; then
    printf '  would run:'
    printf ' %q' "$@"
    printf '\n'
  else
    "$@"
  fi
}

for flag in ticket app_slug scheme ios_bundle_id android_package agent_login jira_site jira_key; do
  [ -n "${!flag}" ] || fail "--${flag//_/-} is missing. Run it with no arguments for the usage."
done
[[ "$ticket" =~ ^[A-Z][A-Z0-9]+-[0-9]+$ ]] || fail "--ticket \"$ticket\" isn't a ticket ID such as SHOP-1."

cd "$(git rev-parse --show-toplevel)"
[ "$(git branch --show-current)" = develop ] || fail "Run it on develop."
[ -z "$(git status --porcelain)" ] || fail "Commit or stash your changes first."

repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
[ "$(gh api "repos/$repo" --jq .permissions.admin)" = true ] ||
  fail "gh must be logged in as an admin of $repo."
code_owner="${code_owner:-$(gh api user --jq .login)}"
agent_id="$(gh api "users/$agent_login" --jq .id)" ||
  fail "GitHub has no account \"$agent_login\". Create the agents' account first (docs/setup.md)."

echo "Setting up $repo$($dry_run && echo ' (dry run)')"

echo "1. Replacing the template's values"
values=(
  --githubRepo "$repo" --codeOwner "$code_owner"
  --agentLogin "$agent_login" --agentId "$agent_id" --keychainService "$app_slug-gh-agent"
  --jiraSite "$jira_site" --jiraKey "$jira_key"
  --iosBundleId "$ios_bundle_id" --androidPackage "$android_package"
  --scheme "$scheme" --appSlug "$app_slug"
)
template_values() {
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/template-values.ts "$@"
}
# apply writes this record. The working tree is clean here, so if it exists, it is committed, and so
# are the replaced values: an earlier run stopped later than that.
replaced=false
if [ -f scripts/template-copy.json ]; then replaced=true; fi
if $dry_run; then
  template_values apply --dry-run "${values[@]}"
else
  template_values apply "${values[@]}"
  if ! $replaced; then
    # A longer or shorter name can shift a Markdown table.
    npx prettier --write --log-level warn .
  fi
  GITHUB_REPOSITORY="$repo" template_values check
fi
if ! $replaced; then
  run git add -A
  run git commit -m "($ticket): Set up $app_slug from the template"
fi
# The one direct push the process allows: npm ci has turned the pre-push hook on (docs/setup.md §2).
run git push --no-verify origin develop

echo "2. Setting up GitHub"
run gh api -X PATCH "repos/$repo" --silent \
  -F allow_merge_commit=true -F allow_squash_merge=false -F allow_rebase_merge=false \
  -F is_template=false
if ! gh api "repos/$repo/branches/main" --silent 2>/dev/null; then
  run gh api -X POST "repos/$repo/git/refs" --silent \
    -f ref=refs/heads/main -f sha="$(git rev-parse HEAD)"
fi
run gh api -X PATCH "repos/$repo" --silent -f default_branch=develop
run gh api -X PUT "repos/$repo/actions/permissions/workflow" --silent \
  -f default_workflow_permissions=read -F can_approve_pull_request_reviews=true
# GitHub refuses rulesets in a private repository on GitHub Free, at the list or at the first
# create, with an answer that names the upgrade. Then the copy goes on without them (docs/setup.md).
private="$(gh api "repos/$repo" --jq .private)"
free=false
err="$(git rev-parse --git-dir)/setup-repo.err" # GitHub's answer when a call fails
trap 'rm -f "$err"' EXIT
free_refusal() {
  [ "$private" = true ] && grep -q "Upgrade to GitHub Pro" "$err"
}
if existing="$(gh api "repos/$repo/rulesets" --jq '.[].name' 2>"$err")"; then
  for file in .github/rulesets/*.json; do
    name="$(node -p "require('./$file').name")"
    if grep -qxF "$name" <<<"$existing"; then
      echo "  ruleset \"$name\" exists, left as it is"
    elif $dry_run; then
      run gh api -X POST "repos/$repo/rulesets" --silent --input "$file"
    elif ! gh api -X POST "repos/$repo/rulesets" --silent --input "$file" 2>"$err"; then
      free_refusal || { cat "$err" >&2; fail "GitHub refused the ruleset in $file."; }
      free=true
      break
    fi
  done
  if $dry_run && [ "$private" = true ]; then
    echo "  (on GitHub Free, a private repository refuses these, and the run would skip them)"
  fi
elif free_refusal; then
  free=true
else
  cat "$err" >&2
  fail "GitHub didn't list the rulesets of $repo."
fi
if $free; then
  echo "  GitHub refused the rulesets: $repo is private on GitHub Free. Skipped them all."
  echo "  GitHub won't enforce pull requests into develop, main and release/*, the required check,"
  echo "  people-only merges into main, code-owner review of rule files, or the tag rules."
  echo "  The agents' hooks and the pre-push hook still apply. See docs/setup.md, \"A private copy on GitHub Free\"."
fi
run gh api -X PUT "repos/$repo/collaborators/$agent_login" --silent -f permission=push

echo "Done$($dry_run && echo ' (dry run: nothing changed)'). Next, docs/setup.md:"
echo "  - $agent_login accepts the invite and creates its token."
echo "  - Each teammate puts the token in the Keychain as $app_slug-gh-agent."
if $free; then
  echo "  - Each teammate runs npm install, which turns the pre-push hook on."
fi

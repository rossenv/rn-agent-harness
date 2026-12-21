#!/bin/sh
# Warns when this clone's pre-push hook (.githooks/) is off. `npm install` turns it on.
# On a private copy on GitHub Free, the hook is what keeps direct pushes off develop, main and
# release/* (docs/setup.md). session-identity.sh (Claude Code) and codex.sh (Codex) run it.
#   check-git-hooks.sh [repo dir]
dir="${1:-.}"
git -C "$dir" rev-parse --git-dir >/dev/null 2>&1 || exit 0
if [ "$(git -C "$dir" config core.hooksPath)" != .githooks ]; then
  echo "Git hooks: the pre-push hook is off in this clone, so nothing stops a direct push to develop, main or release/*. Tell the teammate to run npm install."
fi
exit 0

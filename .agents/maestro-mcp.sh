#!/bin/sh
# Starts the Maestro MCP server for Claude Code (.mcp.json) and Codex (.codex/config.toml).
# Tools start MCP servers without your shell profile, so Maestro may not see ANDROID_HOME
# and then finds no Android emulator. This falls back to the Android Studio default.
# After `brew upgrade maestro`, restart the agent: a running server still points at the old files.
if [ -z "$ANDROID_HOME" ]; then
  if [ -d "$HOME/Library/Android/sdk" ]; then
    ANDROID_HOME="$HOME/Library/Android/sdk"
  elif [ -d "$HOME/Android/Sdk" ]; then
    ANDROID_HOME="$HOME/Android/Sdk"
  fi
  export ANDROID_HOME
fi
exec maestro mcp "$@"

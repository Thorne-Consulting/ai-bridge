#!/usr/bin/env bash
# SessionStart hook: shows the first-time setup reminder once, then stays silent.
# The marker file is in the plugin data folder, which survives plugin updates.
# Full checklist: ../SETUP.md

[ -n "${CLAUDE_PLUGIN_DATA:-}" ] || exit 0
marker="${CLAUDE_PLUGIN_DATA}/setup-shown"
[ -f "$marker" ] && exit 0
# If the marker cannot be written, stay silent. A reminder on every session is worse than none.
mkdir -p "$CLAUDE_PLUGIN_DATA" && touch "$marker" || exit 0

# Static JSON, so no escaping is needed.
cat <<'EOF'
{
  "systemMessage": "gchat-update is installed. First-time setup: 1) Run /mcp, select gchat, click Authenticate. 2) Ask Claude: \"List my Google Chat spaces.\" to verify. Full checklist: SETUP.md in the gchat-update plugin.",
  "hookSpecificOutput": {
    "hookEventName": "SessionStart",
    "additionalContext": "The gchat-update plugin is new on this machine and the user may not have finished setup. If they ask about Google Chat or setup, give these steps: run /mcp, select gchat, click Authenticate with the Google Workspace account; then verify with the list_spaces tool. Do not start setup unless they ask."
  }
}
EOF

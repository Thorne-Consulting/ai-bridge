#!/usr/bin/env bash
# SessionStart hook: gives Claude a first-time setup notice once, then stays silent.
# Claude Code adds this script's stdout to Claude's context, and Claude relays the notice
# in its first reply. A `systemMessage` field was tried first; the desktop app did not show it.
# The marker file is in the plugin data folder, which survives plugin updates.
# Full checklist: ../SETUP.md

[ -n "${CLAUDE_PLUGIN_DATA:-}" ] || exit 0
marker="${CLAUDE_PLUGIN_DATA}/setup-shown"
[ -f "$marker" ] && exit 0
# If the marker cannot be written, stay silent. A notice on every session is worse than none.
mkdir -p "$CLAUDE_PLUGIN_DATA" && touch "$marker" || exit 0

cat <<'EOF'
gchat-update first-run notice. This notice is given once.

The gchat-update plugin is new or updated on this machine. At the start of your first reply
in this session, show the user the notice below. Then continue with their request.
Do not start the setup yourself unless the user asks.

Notice to show:
gchat-update is installed. To finish setup:
1. Run /mcp, select gchat, and click Authenticate.
2. Ask "List my Google Chat spaces." to check that it works.
Full checklist: https://github.com/Thorne-Consulting/ai-bridge/blob/main/connectors/google-chat/plugin/SETUP.md
EOF

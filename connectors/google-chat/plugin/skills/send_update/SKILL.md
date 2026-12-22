---
name: send_update
description: Summarizes recent work or git changes and posts a status update to Google Chat as the authenticated user. Use when the user asks to send an update to Google Chat.
---

# Send Update to Google Chat

Draft a concise status update and post it to a Google Chat space as the authenticated Google Workspace user via the `gchat` MCP server.

## Workflow

1. **Draft the update**
   - If the user already specified the exact message to post, use that content (light cleanup only if requested).
   - Otherwise, inspect recent git commits (`git log -n 5 --oneline`) and/or summarize the completed tasks from the current session into a concise, readable **2–4 bullet** update.
   - Keep bullets action-oriented, specific, and free of secrets, tokens, or noisy boilerplate.

2. **Find the target Google Chat space**
   - Call the `list_spaces` MCP tool to retrieve the user's accessible Google Chat spaces.
   - Match the space name requested by the user (case-insensitive match against `displayName` or exact `name` like `spaces/AAAA...`).
   - If the user did not specify a space, or if multiple spaces match ambiguously, ask the user which space to post to before continuing (listing the matching `displayName` values and IDs).
   - If `list_spaces` returns an authentication error, tell the user to run `/mcp` in Claude Code, select the `gchat` server, and click **Authenticate** to sign in with Google Workspace.

3. **Confirm before sending (required)**
   - Show the user:
     - The **target space** (`displayName` and `name`).
     - The **exact draft message** to be posted.
   - Explicitly ask the user to confirm (or edit) before sending. **Never** call `send_message` without explicit confirmation.

4. **Send the message**
   - Once the user confirms, call `send_message` with `space_name` (the space's `name`, e.g., `spaces/AAAA...`) and `text` (the confirmed draft).
   - Report the confirmation result with the target space name, `messageId`, and timestamp (`createTime`).
   - If Google Chat returns a 400 or 403 error, surface the returned error message clearly so the user knows whether it is a space membership, permission, or configuration issue.

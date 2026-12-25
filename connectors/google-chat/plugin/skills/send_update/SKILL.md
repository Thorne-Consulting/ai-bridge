---
name: send_update
description: Summarizes recent work or git changes and posts a cleanly formatted Markdown status update (with optional multiple images) to Google Chat as the authenticated user. Use when the user asks to send an update to Google Chat.
---

# Send Update to Google Chat

Draft a crisp, typographically clean Google Chat Markdown update (plus optional image attachments) and post it as the authenticated Google Workspace user via the `gchat` MCP server.

## Workflow

1. **Draft the update using Google Chat Markdown**
   - If the user provided exact text, keep their intent while fixing formatting into valid Google Chat Markdown (unless they ask for verbatim raw text).
   - Otherwise, inspect recent git commits (`git log -n 5 --oneline`) and/or summarize completed work from the current session into a scannable **2–4 bullet** update.
   - Follow this template:

     ```markdown
     ### <Project / Topic> — Status Update

     - **<Area>:** <concise outcome with `code` or [PR link](https://...) where helpful>
     - **<Area>:** <concise outcome>
     - **<Area>:** <concise outcome>

     > _<Optional blocker, follow-up, or next step>_
     ```

   - **Google Chat Markdown rules (CRITICAL):**
     - **Always use `- ` or `1. ` for lists**, with a **blank line before the list**. Never use literal `• ` bullets (Google Chat collapses them onto one run-on line).
     - **Supported:** `#` / `##` / `###` headings (max H3), `**bold**`, `*italic*`, `~strikethrough~` (single tilde), `[label](https://url)` links, `` `inline code` ``, ```` ```fenced code blocks``` ````, `> blockquotes`, nested lists (up to 5 levels), and `| tables |` (keep tables narrow).
     - **Avoid:** H4–H6 (`####`), `~~double tilde~~`, raw `![alt](url)` (use `images` instead), and noisy boilerplate or secrets.

2. **Prepare images (optional, supports multiple)**
   - If the user provides screenshots, local image files, or direct HTTPS image URLs, pass them in the `images` array on `send_message` (up to 10 images per message):
     - Local file: `{ "filename": "shot.png", "mime_type": "image/png", "base64": "<base64>" }`
     - Direct HTTPS URL: `{ "filename": "shot.png", "url": "https://..." }`
   - Never embed `![alt](url)` expecting Google Chat to inline it.

3. **Find the target Google Chat space**
   - Call `list_spaces` to retrieve accessible spaces.
   - Match the requested space (case-insensitive `displayName` or exact `name` like `spaces/AAAA...`).
   - If unspecified or ambiguous, ask the user which space to post to (listing matching `displayName` values and IDs).
   - If `list_spaces` returns an authentication error, tell the user to run `/mcp` → select `gchat` → click **Authenticate**.

4. **Confirm before sending (required)**
   - Show the **target space** (`displayName` and `name`), the **exact Markdown draft**, and the list of **image filenames** (if any).
   - Wait for explicit confirmation before calling `send_message`.

5. **Send the message**
   - Call `send_message` with `space_name`, `text`, optional `images`, and optional `thread_name`.
   - Confirm success with the target space name, `messageId`, `createTime`, and `attachmentCount`.
   - If Google Chat returns `400`, `403`, or `404`, surface the exact error message clearly.

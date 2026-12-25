---
name: send_update
description: Summarizes recent work or git changes and posts a crisp, Markdown-formatted status update (with optional image attachments) to the "Product Updates | Engineering" Google Chat space as the authenticated user. Use when the user asks to send/post an update, share progress, recap recent commits, or message Google Chat.
---

# Send Update to Google Chat

Draft a scannable, stakeholder-ready Google Chat Markdown update (with optional image attachments) and post it as the authenticated Google Workspace user via the `gchat` MCP server.

**Default target space:** `Product Updates | Engineering`
*(Use this space whenever the user does not specify another space. Only override it if the user explicitly names a different channel or space.)*

## Workflow

1. **Gather real context (never invent details)**
   - If the user provided the update text, preserve their meaning and format it cleanly into Google Chat Markdown (unless they ask for verbatim raw text).
   - Otherwise, check recent context from the current session and, if inside a git repo, run `git log -n 5 --oneline` (and `git status --short` / `git diff --stat` if uncommitted changes are relevant).
   - Never fabricate PR links, commit hashes, metrics, or test results. Only include links or numbers directly observed in this session.
   - Strip all secrets, tokens, API keys, `.env` contents, and private internal URLs.

2. **Draft a concise, readable update**
   - Write for teammates and stakeholders: emphasize **what changed and why it matters**, not raw file dumps or noisy commit messages.
   - Keep it to **2–4 scannable bullets** unless the user asks for a longer report.
   - Use this template:

     ```markdown
     ### <Project / Feature> — Update

     - **<Area>:** <outcome in plain language, with `symbol`/PR [link](https://...) if verified>
     - **<Area>:** <outcome>
     - **<Area>:** <outcome>

     > _Next: <optional follow-up, review ask, or blocker>_
     ```

   - **Google Chat Markdown rules:**
     - Always use `- ` or `1. ` for lists with a **blank line before the list**. Never use literal `• ` bullets.
     - Supported: `#`/`##`/`###` (max H3), `**bold**`, `*italic*`, `~strikethrough~` (single tilde), `[label](https://url)`, `` `inline code` ``, ```` ```code blocks``` ````, `> blockquotes`, nested lists (max 5 levels), and narrow `| tables |`.
     - Avoid: H4–H6 (`####`), `~~double tilde~~`, and raw `![alt](url)` inside `text` (attach images via `images` instead).

3. **Attach images when provided (optional, up to 10)**
   - For **local files**, encode real bytes first (for example: `base64 -i <path> | tr -d '\n'`) and pass `{ "filename": "<name.png>", "mime_type": "image/png", "base64": "<encoded>" }`. Never pass a file path in `base64`.
   - For **direct public HTTPS image URLs**, pass `{ "filename": "<name.png>", "url": "https://..." }`.
   - Supported types: PNG, JPEG, GIF, WebP, SVG (max 15 MB per image). If a file is larger, tell the user instead of failing silently.

4. **Resolve the target Google Chat space**
   - Call `list_spaces`.
   - If the user did **not** specify a space, match **`Product Updates | Engineering`** (case-insensitive exact match on `displayName`).
   - If the user **did** specify a space, match that space (case-insensitive `displayName` or exact `name` like `spaces/AAAA...`).
   - If the target space is not found or matches multiple spaces ambiguously, stop and ask the user which space to post to (show matching `displayName` values and `name` IDs).
   - If `list_spaces` returns an authentication error, tell the user to run `/mcp` → select `gchat` → click **Authenticate**.

5. **Confirm before sending (required)**
   - Show:
     - **Target space:** `<displayName>` (`<space_name>`) — plus `thread_name` if replying in a thread
     - **Exact Markdown draft**
     - **Attachments:** image filenames (if any)
   - Ask for explicit confirmation before calling `send_message`. Never send without approval.

6. **Send and report**
   - Call `send_message` with `space_name`, `text`, and optional `images` / `thread_name`.
   - Report the target space, `messageId`, `createTime`, and `attachmentCount`.
   - On `400`/`401`/`403`/`404`, surface the exact error message clearly with the next step (e.g., re-authenticate via `/mcp`, verify space membership, or check file size/format).

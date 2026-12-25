---
name: outline_docs
description: Searches, reads, creates, and updates documents in Outline wiki as the authenticated user. Use when the user asks to look up internal docs, summarize a wiki page, or publish/update documentation in Outline.
---

# Outline Docs

1. **Search before creating**
   - Call `search_docs` (and `list_collections` when needed) before drafting a new document to avoid duplicates.
   - If you hit an authentication error, tell the user to run `/mcp` → select `outline` → click **Authenticate** and paste their Outline API token (Settings → API & Apps).

2. **Confirm writes**
   - Before calling `create_doc` or `update_doc`, show the target collection/document, title, and Markdown draft (or note `append: true`), and wait for explicit confirmation.

3. **Report links cleanly**
   - Share the document title, ID, and URL returned by Outline.

---
name: github_summary
description: Summarizes open pull requests, issues, or repository activity from GitHub and drafts issues or PR comments as the authenticated user. Use when the user asks about GitHub PRs, issues, repos, or code search.
---

# GitHub Bridge

1. **Read freely, confirm writes**
   - Call `list_repos`, `list_prs`, `get_pr`, `list_issues`, or `search_code` directly to gather context.
   - If you hit an authentication error, tell the user to run `/mcp` → select `github` → click **Authenticate**.
   - Before calling `create_issue` or `comment_on_pr`, show the exact `owner/repo`, target number/title, and body, and wait for explicit confirmation.

2. **Pair cleanly with Google Chat updates**
   - When asked to share a PR/release recap, pull real PR titles/URLs via `list_prs` / `get_pr` before handing off to `send_update`.

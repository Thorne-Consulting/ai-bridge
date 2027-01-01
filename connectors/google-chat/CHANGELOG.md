# Changelog

All notable changes to the `google-chat` connector and, up to 1.3.2, the `gchat-update` Claude Code plugin.
From 2.0.0, plugin changes are in [`plugins/thornex-engineering/CHANGELOG.md`](../../plugins/thornex-engineering/CHANGELOG.md).

## [1.3.4] - 2026-12-31
- Fixed a reconnect loop that used up the Workers KV daily read limit: `GET /mcp` opened an SSE stream that closed at once, so each open Claude session reconnected about once a second, and each reconnect cost a KV read. The Worker now answers `GET /mcp` with 405, which tells the client that there is no stream.

## [1.3.3] - 2026-12-30
- Fixed `check_updates` failing with a GitHub 403: the Worker called the GitHub API with no token, so GitHub counted the requests against Cloudflare's shared IP addresses. The Worker now sends the optional `GITHUB_TOKEN` secret.
- The error now says "rate limit" only when GitHub reports one.

## [1.3.2] - 2026-12-26
- Fixed the first-run setup reminder: the desktop app did not display the hook's `systemMessage`. The hook now gives the notice to Claude, and Claude shows it at the start of its first reply.

## [1.3.1] - 2026-12-25
- Fixed the empty row between an update's heading and its bullets: the Markdown normalizer no longer adds a blank line between a heading and the list below it, and removes one if the draft has it.
- Added `plugin/SETUP.md`, a first-time setup checklist with install commands, sign-in steps, verification, and org-admin rollout steps.
- Added a `SessionStart` hook (`plugin/hooks/hooks.json` + `plugin/scripts/first-run.sh`) that shows a short setup reminder once after install.

## [1.3.0] - 2026-12-25
- Added `check_updates` MCP tool (backed by GitHub `main` `plugin.json` + `CHANGELOG.md`, cached 15 min) so Claude can detect newer releases and summarize what changed.
- Embedded the loaded plugin version inside `send_update/SKILL.md` so Claude compares accurately and recommends `/plugin marketplace update ai-bridge` when outdated.

## [1.2.0] - 2026-12-25
- Defaulted `send_update` to the **`Product Updates | Engineering`** Google Chat space.
- Added fast streaming media uploads (`create_upload_urls` + `PUT /attachments/upload` + `plugin/scripts/upload.sh`) supporting images and videos up to **200 MB** with zero base64 tokens.
- Added ADR 0001 documenting direct streaming media uploads.
- Tightened drafting, grounding, and error-recovery guidelines in `send_update`.

## [1.1.0] - 2026-12-24
- Added full Google Chat `MARKUP_SYNTAX_MARKDOWN` normalizer (`src/markdown.ts` + unit tests).
- Added multi-image attachment support and `thread_name` reply threading.
- Improved `404: Google Chat app not found` diagnostics.

## [1.0.0] - 2026-12-21
- Initial release with Cloudflare Workers OAuth 2.1 proxy, Google Workspace OAuth, AES-256-GCM encrypted token refresh in `OAUTH_KV`, `list_spaces`, and `send_message`.

# ADR 0001: Direct Streaming Media Uploads for Remote MCP Connectors

- **Status:** Accepted
- **Date:** 2026-12-24
- **Scope:** `connectors/google-chat` (reusable pattern for future media-capable remote MCP connectors)

## Context

Remote HTTP MCP servers deployed on Cloudflare Workers cannot read files directly from a developer's local disk. When attaching screenshots or videos to Google Chat messages via `send_message`, naively passing base64-encoded bytes through the MCP tool call forces the LLM to generate every character of base64 as output tokens:

- A 500 KB PNG becomes ~670 KB of base64 (~150,000+ LLM output tokens), taking minutes and risking truncation.
- Videos (10–200 MB) are completely unusable via base64 through an LLM.

We also need to preserve `ai-bridge`'s core constraints:

1. **Zero secrets or OAuth client credentials on developer machines.**
2. **Zero additional infrastructure** (no R2/S3 buckets, no new servers).
3. **Pure zero-install HTTP Claude Code plugin** (no local Node/stdio daemon required).

## Decision

Use a **signed, single-use, streaming upload proxy** hosted on the connector's existing Cloudflare Worker, paired with a tiny parallel shell helper bundled in the plugin:

1. **MCP tool `create_upload_urls(space_name, files)`** issues short-lived (5-minute) HMAC-SHA-256 tickets signed with HKDF-derived key material from `COOKIE_ENCRYPTION_KEY`, bound to `userId`, `spaceName`, `filename`, and `mimeType`. Each ticket stores a random nonce in `OAUTH_KV` (`expirationTtl: 300`).
2. **Plugin helper `${CLAUDE_PLUGIN_ROOT}/scripts/upload.sh`** streams all local files in parallel (`curl -sfS -X PUT --data-binary @<file> "<upload_url>"`) and outputs ready-to-pass JSON `[{ "filename": "...", "token": "..." }]`.
3. **Worker endpoint `PUT /attachments/upload?ticket=<signed>`** verifies signature and expiry, deletes the KV nonce on first use (replay-proof), refreshes the user's Google OAuth token server-side, and pipes raw bytes via `ReadableStream` / `FixedLengthStream` directly into Google Chat's `attachments:upload` (`multipart/related`). Media bytes are never buffered in full or stored at rest on Cloudflare.
4. **MCP tool `send_message(..., attachment_tokens)`** attaches the returned tokens and posts the Markdown message as the authenticated user.

Already-hosted public HTTPS media URLs continue to stream server-side via `images: [{ filename, url }]` (SSRF-protected against private/loopback/link-local/metadata addresses).

## Alternatives Considered

### A. Base64 inside MCP tool calls *(rejected as primary path)*
- **Pros:** Single tool call; works in environments without shell access.
- **Cons:** Extremely slow (150k+ LLM tokens for a single screenshot), expensive, hits payload limits, and unusable for videos. Kept only as a documented legacy fallback.

### B. Local stdio MCP companion wrapper *(rejected)*
- **Pros:** Completely invisible to the LLM (`send_message` could accept raw local file paths).
- **Cons:** Breaks the zero-install remote HTTP plugin model — every teammate must install and maintain a local runtime/process.

### C. Direct-to-Google resumable upload (`uploadType=resumable`) *(deferred future optimization)*
- **Pros:** Reduces uploads from 2 hops (`Disk → Worker → Google`) to 1 hop (`Disk → Google`), eliminating Worker bandwidth/CPU for very large (100–200 MB) videos while keeping OAuth tokens on the Worker.
- **Cons:** Requires verifying whether Google Chat's `attachments:upload` endpoint supports unauthenticated resumable session URLs directly from `curl`. Revisit if large 100+ MB video uploads become frequent.

## Security Model

- Tickets are HMAC-SHA-256 signed with a domain-separated HKDF key (`hmac-sha256:upload-ticket:v1`).
- Tickets expire after 5 minutes and are **single-use** via immediate KV nonce deletion.
- Upload scope is strictly bound to the authenticated `userId`, `spaceName`, sanitized `filename`, and allowlisted image/video MIME type.
- Files exceeding Google Chat's 200 MB limit are rejected.
- Zero media bytes or secrets persist on Cloudflare or developer laptops.

## Consequences

- Local image and video uploads drop from minutes to ~1 second with zero LLM token overhead.
- Supports Google Chat's full 200 MB attachment limit via streaming (`images` + `mp4`/`mov`/`webm`/`mkv`/`mpeg`/`ogv`).
- Adds one small script (`plugin/scripts/upload.sh`) and one new route (`PUT /attachments/upload`) on the existing Worker.
- `upload.sh` relies on `curl` and `node` (both standard on developer machines running Claude Code).

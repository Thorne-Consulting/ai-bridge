# thornex-engineering: first-time setup checklist

Use this checklist the first time you install the `thornex-engineering` plugin.
It takes about three minutes.

The plugin has two MCP servers and two skills:

| MCP server | Shows in `/mcp` as | Skill |
| --- | --- | --- |
| Google Chat | `plugin:thornex-engineering:google-chat` | `thornex-engineering:send_update` |
| Google Calendar | `plugin:thornex-engineering:google-calendar` | `thornex-engineering:schedule` |

## 1. Install

Skip this step if your org admin made the plugin Required. It is installed for you.

In Claude Code (terminal or the desktop Code tab), run these commands in order:

```text
/plugin marketplace add Thorne-Consulting/ai-bridge
/plugin install thornex-engineering@ai-bridge
/reload-plugins
```

The same steps from a shell:

```bash
claude plugin marketplace add Thorne-Consulting/ai-bridge
claude plugin install thornex-engineering@ai-bridge
```

### If you have the old plugins

`thornex-engineering` replaces `gchat-update` and `gcal-bridge`. Remove the old ones, or you
get each server two times:

```bash
claude plugin uninstall gchat-update@ai-bridge
claude plugin uninstall gcal-bridge@ai-bridge
```

Then do step 2 again. The server names changed, so the old sign-ins do not carry over.

## 2. Sign in to Google

Do this one time for each server.

1. Run `/mcp`.
2. Select **google-chat**.
3. Click **Authenticate**.
4. Sign in with your Thorne Google Workspace account.
5. Approve the two Chat permissions: see your spaces, and send messages as you.
6. Run `/mcp` again, select **google-calendar**, and click **Authenticate**.
7. Approve the Calendar permissions: see your calendars and events, and change events.

No Google client secret is stored on your machine. The Workers keep the encrypted tokens.

## 3. Verify

- [ ] `claude plugin list` shows `thornex-engineering@ai-bridge` with status **enabled**.
- [ ] `/mcp` shows **google-chat** and **google-calendar** as connected.
- [ ] Ask Claude: `List my Google Chat spaces.` You get a list of your spaces.
- [ ] Ask Claude: `What is on my calendar this week?` You get your events.
- [ ] Ask Claude: `Send a test update to <a test space you own>.` Claude shows the draft and
      the target space, and asks you to confirm. The message appears in Google Chat.

If a server does not connect, check that its Worker is up:

```bash
curl https://gchat-mcp-server.mythorneai.workers.dev/health
```

```bash
curl https://gcal-mcp-server.mythorneai.workers.dev/health
```

The correct answers are `{"ok":true,"service":"gchat-mcp-server"}` and
`{"ok":true,"service":"gcal-mcp-server"}`.

## 4. Use it

- **Google Chat:** ask Claude to post an update, for example `Send an update about today's work.`
  The default space is **Product Updates | Engineering**. Name a different space to change it.
  Claude always shows the draft and waits for your confirmation before it sends.
- **Google Calendar:** ask about your schedule or free time, or ask Claude to create a meeting.
  Claude shows the event details and waits for your confirmation before it changes an event.

## 5. Update

```text
/plugin marketplace update ai-bridge
/reload-plugins
```

The plugin also checks for a newer signed release and tells you when one is available.

## Problems

| Symptom | Fix |
| --- | --- |
| Authentication error from a tool | Run `/mcp`, select the server, click **Authenticate** again. |
| `404: Google Chat app not found` | The Google Chat app config is missing. Tell an admin. See the [connector README](../../connectors/google-chat/README.md). |
| Space not found | You must be a member of the space. Check the exact space name. |
| A server is not in `/mcp` | Run `/reload-plugins`, or start a new session. |
| Each server shows two times | An old plugin is still installed. See "If you have the old plugins". |

## The first-run reminder (hook)

The plugin has a `SessionStart` hook in [`hooks/hooks.json`](./hooks/hooks.json).
It runs [`scripts/first-run.sh`](./scripts/first-run.sh) when a session starts.
The hook is on when the plugin is enabled. You do not enable it separately.

- The first time, it gives Claude a short notice about steps 2 and 3. Claude shows the notice
  at the start of its first reply in that session.
- It then writes a marker file, `setup-shown`, in the plugin data folder, and stays silent.
- It runs only when a new session starts. It does not run on resume or on `/reload-plugins`.
- To see the reminder again, delete the marker and start a new session:

```bash
rm ~/.claude/plugins/data/*thornex-engineering*/setup-shown
```

The hook needs `bash`. On Windows without Git Bash it does not run, and the plugin still works.

## For org admins: make the plugin Required

You need a Claude Team or Enterprise plan and the Owner role.
These steps come from the Claude docs. Test them on one account first.

If `gchat-update` is Required today, change that entry to `thornex-engineering`.

**Option 1: claude.ai plugin sync**

1. Open claude.ai and go to **Organization settings > Plugins & skills**.
2. Click **Add > Sync from GitHub** and select `Thorne-Consulting/ai-bridge`.
3. Set **Default access** to **Required** for `thornex-engineering`.

**Option 2: managed settings**

1. Go to **Organization settings > Claude Code > Managed settings**.
2. Add this JSON:

```json
{
  "extraKnownMarketplaces": {
    "ai-bridge": {
      "source": { "source": "github", "repo": "Thorne-Consulting/ai-bridge" },
      "autoUpdate": true
    }
  },
  "enabledPlugins": {
    "thornex-engineering@ai-bridge": true
  }
}
```

With either option, each person must still do step 2 (sign in) and step 3 (verify).

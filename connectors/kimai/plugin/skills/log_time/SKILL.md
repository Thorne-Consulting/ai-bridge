---
name: log_time
description: Looks up Kimai projects and activities, starts or stops timers, and logs completed time entries as the authenticated user. Use when the user asks to track time, check hours, start/stop a timer, or log work in Kimai.
---

# Log Time in Kimai

1. **Resolve project and activity IDs first**
   - Call `list_projects` and `list_activities` to match the user's requested project/activity.
   - If the match is ambiguous or missing, ask the user before proceeding.
   - If you hit an authentication error, tell the user to run `/mcp` → select `kimai` → click **Authenticate** and paste their Kimai 2 Bearer API token (Profile → API Access).

2. **Check timezone when logging timestamps**
   - Call `whoami` if needed to confirm the user's Kimai timezone before constructing `begin`/`end` timestamps.

3. **Confirm before mutating**
   - Before calling `start_timer`, `stop_timer`, or `log_time`, show the exact project, activity, start/end times (or timer ID), description, and tags, and wait for explicit confirmation.

4. **Execute and report**
   - Run the confirmed tool call and report the resulting timesheet ID and recorded window/duration.

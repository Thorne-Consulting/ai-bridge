---
name: schedule
description: Checks Google Calendar events, finds free time slots, creates/updates meetings, and manages RSVPs via the official Google Calendar MCP API. Use when the user asks about their schedule, availability, or meetings.
---

# Google Calendar Bridge

1. **Read freely, confirm changes**
   - Use read tools (`list_calendars`, `list_events`, `search_events`, `suggest_time`, `get_event`) directly.
   - If you hit an authentication error, tell the user to run `/mcp` → select `thorne-google-calendar` → click **Authenticate**.
   - Before calling `create_event`, `update_event`, `delete_event`, or `respond_to_event`, show the event title, time/timezone, attendees, and location/link, and wait for explicit confirmation.

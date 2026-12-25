import type { AuthProps } from "@ai-bridge/auth-core";
import { formatMcpError, formatMcpJson } from "@ai-bridge/mcp-kit";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getKimaiApiToken } from "./auth";
import {
  createTimesheet,
  getMe,
  listActivities,
  listCustomers,
  listProjects,
  listTimesheets,
  startTimesheet,
  stopTimesheet,
} from "./client";
import type { Env } from "./types";

export function createKimaiServer(env: Env, props: AuthProps): McpServer {
  const server = new McpServer({
    name: "kimai-time",
    version: "1.0.0",
  });

  server.registerTool(
    "whoami",
    {
      title: "Current Kimai User",
      description: "Returns the authenticated Kimai 2 user profile and timezone.",
    },
    async () => {
      try {
        const token = await getKimaiApiToken(env, props.userId);
        return formatMcpJson(await getMe(env.KIMAI_BASE_URL, token));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_customers",
    {
      title: "List Kimai Customers",
      description: "Lists visible Kimai customers, optionally filtered by search term.",
      inputSchema: {
        term: z.string().optional().describe("Optional search term."),
      },
    },
    async ({ term }) => {
      try {
        const token = await getKimaiApiToken(env, props.userId);
        return formatMcpJson(await listCustomers(env.KIMAI_BASE_URL, token, term));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_projects",
    {
      title: "List Kimai Projects",
      description: "Lists visible Kimai projects, optionally filtered by customer ID or search term.",
      inputSchema: {
        customer_id: z.number().int().positive().optional(),
        term: z.string().optional(),
      },
    },
    async ({ customer_id, term }) => {
      try {
        const token = await getKimaiApiToken(env, props.userId);
        return formatMcpJson(
          await listProjects(env.KIMAI_BASE_URL, token, { customer: customer_id, term })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_activities",
    {
      title: "List Kimai Activities",
      description: "Lists visible Kimai activities, optionally scoped to a project ID.",
      inputSchema: {
        project_id: z.number().int().positive().optional(),
        term: z.string().optional(),
      },
    },
    async ({ project_id, term }) => {
      try {
        const token = await getKimaiApiToken(env, props.userId);
        return formatMcpJson(
          await listActivities(env.KIMAI_BASE_URL, token, { project: project_id, term })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "list_timesheets",
    {
      title: "List Kimai Timesheets",
      description: "Lists the user's timesheet entries (supports active-only filter and date range).",
      inputSchema: {
        begin: z.string().optional().describe("ISO-8601 start date/time filter (e.g. 2026-12-01T00:00:00)."),
        end: z.string().optional().describe("ISO-8601 end date/time filter."),
        active: z.boolean().optional().describe("If true, returns only currently running timers."),
        project_id: z.number().int().positive().optional(),
        activity_id: z.number().int().positive().optional(),
        size: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ begin, end, active, project_id, activity_id, size }) => {
      try {
        const token = await getKimaiApiToken(env, props.userId);
        return formatMcpJson(
          await listTimesheets(env.KIMAI_BASE_URL, token, {
            begin,
            end,
            active,
            project: project_id,
            activity: activity_id,
            size,
          })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "start_timer",
    {
      title: "Start Kimai Timer",
      description: "Starts a new running timesheet timer in Kimai. Confirm project, activity, and description with the user first.",
      inputSchema: {
        project_id: z.number().int().positive(),
        activity_id: z.number().int().positive(),
        description: z.string().optional(),
        tags: z.string().optional().describe("Comma-separated tags."),
        begin: z.string().optional().describe("Optional ISO-8601 start timestamp (defaults to now in Kimai)."),
      },
    },
    async ({ project_id, activity_id, description, tags, begin }) => {
      try {
        const token = await getKimaiApiToken(env, props.userId);
        return formatMcpJson(
          await startTimesheet(env.KIMAI_BASE_URL, token, {
            project: project_id,
            activity: activity_id,
            description,
            tags,
            begin,
          })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "stop_timer",
    {
      title: "Stop Kimai Timer",
      description: "Stops an active Kimai timesheet timer by ID.",
      inputSchema: {
        timesheet_id: z.number().int().positive(),
      },
    },
    async ({ timesheet_id }) => {
      try {
        const token = await getKimaiApiToken(env, props.userId);
        return formatMcpJson(await stopTimesheet(env.KIMAI_BASE_URL, token, timesheet_id));
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  server.registerTool(
    "log_time",
    {
      title: "Log Completed Kimai Time Entry",
      description: "Creates a completed timesheet entry with explicit begin and end timestamps. Always confirm details with the user before logging.",
      inputSchema: {
        project_id: z.number().int().positive(),
        activity_id: z.number().int().positive(),
        begin: z.string().describe("Start timestamp (ISO-8601, e.g. 2026-12-24T09:00:00)."),
        end: z.string().describe("End timestamp (ISO-8601, e.g. 2026-12-24T11:30:00)."),
        description: z.string().optional(),
        tags: z.string().optional().describe("Comma-separated tags."),
      },
    },
    async ({ project_id, activity_id, begin, end, description, tags }) => {
      try {
        const token = await getKimaiApiToken(env, props.userId);
        return formatMcpJson(
          await createTimesheet(env.KIMAI_BASE_URL, token, {
            project: project_id,
            activity: activity_id,
            begin,
            end,
            description,
            tags,
          })
        );
      } catch (error) {
        return formatMcpError(error);
      }
    }
  );

  return server;
}

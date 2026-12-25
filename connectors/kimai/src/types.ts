import type { BaseAuthEnv } from "@ai-bridge/auth-core";
import type { McpWorkerEnv } from "@ai-bridge/mcp-kit";

export interface Env extends BaseAuthEnv, McpWorkerEnv {
  /** Base URL of the Kimai 2 server (e.g. "https://kimai.example.com"). */
  KIMAI_BASE_URL: string;
}

export interface KimaiUser {
  id: number;
  username: string;
  alias?: string;
  email?: string;
  timezone?: string;
  language?: string;
}

export interface KimaiCustomer {
  id: number;
  name: string;
  visible?: boolean;
}

export interface KimaiProject {
  id: number;
  name: string;
  customer?: number;
  visible?: boolean;
}

export interface KimaiActivity {
  id: number;
  name: string;
  project?: number | null;
  visible?: boolean;
}

export interface KimaiTimesheet {
  id: number;
  begin: string;
  end: string | null;
  duration?: number;
  description?: string | null;
  project: number | { id: number; name?: string };
  activity: number | { id: number; name?: string };
  tags?: string[];
}

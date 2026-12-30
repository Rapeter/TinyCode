import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport, type StdioServerParameters } from "@modelcontextprotocol/sdk/client/stdio.js";
import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { Type } from "@earendil-works/pi-ai";
import type { TSchema } from "typebox";

export interface McpServerConfig {
  name: string;
  command: string;
  args?: string[];
  cwd?: string;
  env?: Record<string, string>;
  startupTimeoutMs?: number;
}

export interface McpToolDefinition {
  name: string;
  description?: string;
  inputSchema: Record<string, unknown>;
}

export interface McpCallResult {
  content: Array<Record<string, unknown>>;
  isError?: boolean;
}

export interface McpConnection {
  listTools(): Promise<McpToolDefinition[]>;
  callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<McpCallResult>;
  close(): Promise<void>;
}

export interface McpConnector {
  connect(config: McpServerConfig): Promise<McpConnection>;
}

export type McpServerStatus =
  | { name: string; status: "connected"; toolCount: number }
  | { name: string; status: "failed"; toolCount: 0; error: string };

export interface McpManagerOptions {
  connector?: McpConnector;
  startupTimeoutMs?: number;
}

interface ActiveServer {
  config: McpServerConfig;
  connection: McpConnection;
  tools: McpToolDefinition[];
}

export class McpManager {
  private readonly configs: McpServerConfig[];
  private readonly connector: McpConnector;
  private readonly startupTimeoutMs: number;
  private readonly active = new Map<string, ActiveServer>();
  private statuses: McpServerStatus[] = [];

  constructor(configs: readonly McpServerConfig[], options: McpManagerOptions = {}) {
    this.configs = [...configs];
    this.connector = options.connector ?? new StdioMcpConnector();
    this.startupTimeoutMs = options.startupTimeoutMs ?? 10_000;
  }

  async connectAll(): Promise<McpServerStatus[]> {
    await this.close();
    const statuses = await Promise.all(this.configs.map((config) => this.connectOne(config)));
    this.statuses = statuses;
    return [...statuses];
  }

  getStatuses(): McpServerStatus[] {
    return [...this.statuses];
  }

  tools(): AgentTool[] {
    const result: AgentTool[] = [];
    for (const server of this.configs) {
      const active = this.active.get(server.name);
      if (active === undefined) {
        continue;
      }
      result.push(...active.tools.map((definition) => this.asAgentTool(server.name, active.connection, definition)));
    }
    return result;
  }

  async close(): Promise<void> {
    const connections = [...this.active.values()].map((entry) => entry.connection.close().catch(() => undefined));
    this.active.clear();
    this.statuses = [];
    await Promise.all(connections);
  }

  private async connectOne(config: McpServerConfig): Promise<McpServerStatus> {
    const timeoutMs = config.startupTimeoutMs ?? this.startupTimeoutMs;
    let connection: McpConnection | undefined;
    let connectTimedOut = false;
    try {
      const connectPromise = this.connector.connect(config);
      void connectPromise.then(
        (lateConnection) => {
          if (connectTimedOut) {
            void lateConnection.close().catch(() => undefined);
          }
        },
        () => undefined,
      );
      try {
        connection = await withTimeout(
          connectPromise,
          timeoutMs,
          `MCP server '${config.name}' startup timed out`,
        );
      } catch (error) {
        connectTimedOut = true;
        throw error;
      }
      const tools = await withTimeout(
        connection.listTools(),
        timeoutMs,
        `MCP server '${config.name}' tool discovery timed out`,
      );
      this.active.set(config.name, { config, connection, tools });
      return { name: config.name, status: "connected", toolCount: tools.length };
    } catch (error) {
      if (connection !== undefined) {
        await connection.close().catch(() => undefined);
      }
      return {
        name: config.name,
        status: "failed",
        toolCount: 0,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  private asAgentTool(serverName: string, connection: McpConnection, definition: McpToolDefinition): AgentTool {
    const toolName = `mcp__${safeName(serverName)}__${safeName(definition.name)}`;
    const parameters = Type.Unsafe(definition.inputSchema as TSchema);
    return {
      name: toolName,
      label: `${serverName}: ${definition.name}`,
      description: definition.description ?? `MCP tool ${definition.name}`,
      parameters,
      async execute(_toolCallId, params, signal): Promise<AgentToolResult<{ server: string; tool: string; isError: boolean }>> {
        const result = await connection.callTool(definition.name, params as Record<string, unknown>, signal);
        const content = result.content
          .map(toAgentContent)
          .filter((item): item is { type: "text"; text: string } | { type: "image"; data: string; mimeType: string } => item !== undefined);
        return {
          content: content.length > 0 ? content : [{ type: "text", text: JSON.stringify(result) }],
          details: { server: serverName, tool: definition.name, isError: result.isError === true },
        };
      },
    };
  }
}

class StdioMcpConnector implements McpConnector {
  async connect(config: McpServerConfig): Promise<McpConnection> {
    const server: StdioServerParameters = {
      command: config.command,
      ...(config.args === undefined ? {} : { args: config.args }),
      ...(config.cwd === undefined ? {} : { cwd: config.cwd }),
      ...(config.env === undefined ? {} : { env: config.env }),
      stderr: "pipe",
    };
    const transport = new StdioClientTransport(server);
    const client = new Client({ name: "tinycode", version: "0.1.0" });
    await client.connect(transport);
    return {
      listTools: async () => {
        const result = await client.listTools();
        return result.tools.map((tool) => ({
          name: tool.name,
          ...(tool.description === undefined ? {} : { description: tool.description }),
          inputSchema: tool.inputSchema,
        }));
      },
      callTool: async (name, args, signal) => {
        if (signal?.aborted === true) {
          throw new Error("MCP tool call was cancelled");
        }
        const result = await client.callTool({ name, arguments: args });
        const content = "content" in result && Array.isArray(result.content)
          ? result.content.filter(isRecord)
          : [];
        return {
          content,
          ...(isRecord(result) && result.isError === true ? { isError: true } : {}),
        };
      },
      close: () => transport.close(),
    };
  }
}

function safeName(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, "_");
}

function toAgentContent(value: Record<string, unknown>): { type: "text"; text: string } | { type: "image"; data: string; mimeType: string } | undefined {
  if (value.type === "text" && typeof value.text === "string") {
    return { type: "text", text: value.text };
  }
  if (value.type === "image" && typeof value.data === "string" && typeof value.mimeType === "string") {
    return { type: "image", data: value.data, mimeType: value.mimeType };
  }
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}

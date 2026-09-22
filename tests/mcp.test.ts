import { describe, expect, it } from "vitest";

import {
  McpManager,
  type McpConnection,
  type McpConnector,
  type McpServerConfig,
  type McpToolDefinition,
} from "../src/mcp/index.js";

const tool: McpToolDefinition = {
  name: "echo",
  description: "Echo input",
  inputSchema: { type: "object", properties: { text: { type: "string" } } },
};

function connection(definition: McpToolDefinition): McpConnection {
  return {
    listTools: async () => [definition],
    callTool: async (_name, args) => ({
      content: [{ type: "text", text: String(args.text ?? "") }],
    }),
    close: async () => undefined,
  };
}

describe("McpManager", () => {
  it("connects servers in parallel and isolates one server failure", async () => {
    const connector: McpConnector = {
      connect: async (config) => {
        if (config.name === "broken") {
          throw new Error("server unavailable");
        }
        return connection(tool);
      },
    };
    const manager = new McpManager([
      { name: "good", command: "good-server" },
      { name: "broken", command: "broken-server" },
    ], { connector });

    const statuses = await manager.connectAll();

    expect(statuses).toEqual([
      { name: "good", status: "connected", toolCount: 1 },
      { name: "broken", status: "failed", toolCount: 0, error: "server unavailable" },
    ]);
    expect(manager.tools().map((item) => item.name)).toEqual(["mcp__good__echo"]);
    const result = await manager.tools()[0]?.execute("call-1", { text: "hello" }, new AbortController().signal);
    expect(result?.content[0]).toEqual({ type: "text", text: "hello" });
  });

  it("turns a startup timeout into an isolated failed status", async () => {
    const connector: McpConnector = {
      connect: async (_config) => new Promise<McpConnection>(() => undefined),
    };
    const config: McpServerConfig = { name: "slow", command: "slow-server", startupTimeoutMs: 5 };
    const manager = new McpManager([config], { connector });

    const statuses = await manager.connectAll();

    expect(statuses[0]).toMatchObject({ name: "slow", status: "failed", toolCount: 0 });
    if (statuses[0]?.status === "failed") {
      expect(statuses[0].error).toContain("timed out");
    }
  });
});

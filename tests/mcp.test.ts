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

  it("closes connections when tool discovery fails and when a timed-out connect resolves late", async () => {
    let failedDiscoveryClosed = false;
    let lateConnectClosed = false;
    let resolveLateConnect: ((conn: McpConnection) => void) | undefined;

    const connector: McpConnector = {
      connect: async (config) => {
        if (config.name === "bad-discovery") {
          return {
            listTools: async () => {
              throw new Error("listTools crashed");
            },
            callTool: async () => ({ content: [] }),
            close: async () => {
              failedDiscoveryClosed = true;
            },
          };
        }
        if (config.name === "late") {
          return new Promise<McpConnection>((resolve) => {
            resolveLateConnect = resolve;
          });
        }
        return connection(tool);
      },
    };

    const manager = new McpManager([
      { name: "healthy", command: "healthy-server" },
      { name: "bad-discovery", command: "bad-discovery-server" },
      { name: "late", command: "late-server", startupTimeoutMs: 5 },
    ], { connector });

    const statuses = await manager.connectAll();

    expect(statuses).toEqual([
      { name: "healthy", status: "connected", toolCount: 1 },
      { name: "bad-discovery", status: "failed", toolCount: 0, error: "listTools crashed" },
      expect.objectContaining({ name: "late", status: "failed", toolCount: 0 }),
    ]);
    expect(failedDiscoveryClosed).toBe(true);

    resolveLateConnect?.({
      listTools: async () => [tool],
      callTool: async () => ({ content: [] }),
      close: async () => {
        lateConnectClosed = true;
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(lateConnectClosed).toBe(true);
  });

  it("preserves isError in tool details and clears cached statuses on close", async () => {
    let closedCount = 0;
    const connector: McpConnector = {
      connect: async () => ({
        listTools: async () => [tool],
        callTool: async () => ({
          content: [{ type: "text", text: "permission denied" }],
          isError: true,
        }),
        close: async () => {
          closedCount += 1;
        },
      }),
    };
    const manager = new McpManager([{ name: "guard", command: "guard-server" }], { connector });
    await manager.connectAll();

    const result = await manager.tools()[0]?.execute("call-err", {}, new AbortController().signal);
    expect(result?.details).toEqual({ server: "guard", tool: "echo", isError: true });

    await manager.close();
    expect(closedCount).toBe(1);
    expect(manager.tools()).toEqual([]);
    expect(manager.getStatuses()).toEqual([]);
  });
});

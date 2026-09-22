import { describe, expect, it } from "vitest";

import { SubagentManager, type SubagentContext } from "../src/subagents/index.js";

describe("SubagentManager", () => {
  it("limits concurrency and exposes only read-only tools", async () => {
    let active = 0;
    let maximum = 0;
    const runner = async (context: SubagentContext): Promise<string> => {
      active += 1;
      maximum = Math.max(maximum, active);
      expect(context.tools.map((tool) => tool.name)).toEqual(["read", "grep"]);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return `done: ${context.input}`;
    };
    const manager = new SubagentManager({
      maxConcurrency: 2,
      tools: [
        { name: "read" },
        { name: "grep" },
        { name: "write" },
        { name: "bash" },
      ],
      runner,
    });

    const ids = [manager.spawn("one"), manager.spawn("two"), manager.spawn("three")];
    const reports = await Promise.all(ids.map((id) => manager.wait(id)));

    expect(maximum).toBe(2);
    expect(reports.map((report) => report.status)).toEqual(["completed", "completed", "completed"]);
    expect(reports[2]?.output).toBe("done: three");
  });

  it("supports listing and closing a queued agent", async () => {
    const manager = new SubagentManager({
      maxConcurrency: 1,
      tools: [],
      runner: async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        return "done";
      },
    });
    const first = manager.spawn("first");
    const second = manager.spawn("second");

    expect(manager.listAgents().map((agent) => agent.id)).toEqual([first, second]);
    await manager.close(second);
    const report = await manager.wait(second);

    expect(report.status).toBe("closed");
  });
});

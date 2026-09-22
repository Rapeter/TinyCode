import { describe, expect, it } from "vitest";

import {
  createInitialState,
  runCore,
  type AgentState,
  type Decision,
  type ModelPort,
  type Observation,
  type Task,
  type ToolPort,
} from "../src/core/index.js";

const task: Task = {
  id: "task-1",
  input: "inspect the project",
};

function scriptedModel(decisions: readonly Decision[]): ModelPort {
  let index = 0;
  return {
    async decide(_state, _signal) {
      const decision = decisions[index];
      index += 1;
      if (decision === undefined) {
        throw new Error("scripted model ran out of decisions");
      }
      return decision;
    },
  };
}

function recordingTool(observation: Observation): ToolPort & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    async execute(intent, _signal) {
      calls.push(intent.name);
      return observation;
    },
  };
}

describe("pure Agent Core", () => {
  it("returns a direct model response", async () => {
    const result = await runCore(
      task,
      {
        model: scriptedModel([{ kind: "respond", content: "done" }]),
        tool: recordingTool({ toolName: "unused", content: "unused" }),
      },
      { maxIterations: 3, maxToolCalls: 2 },
    );

    expect(result.status).toBe("complete");
    expect(result.output).toBe("done");
    expect(result.state.messages.at(-1)).toEqual({
      role: "assistant",
      content: "done",
    });
  });

  it("feeds a tool observation into the next model decision", async () => {
    const tool = recordingTool({
      toolName: "read",
      content: "file contents",
    });
    const result = await runCore(
      task,
      {
        model: scriptedModel([
          { kind: "call_tool", intent: { name: "read", arguments: { path: "README.md" } } },
          { kind: "respond", content: "I found the file" },
        ]),
        tool,
      },
      { maxIterations: 3, maxToolCalls: 2 },
    );

    expect(result.status).toBe("complete");
    expect(result.state.observations).toEqual([
      { toolName: "read", content: "file contents" },
    ]);
    expect(tool.calls).toEqual(["read"]);
  });

  it("stops with an explicit human-input request", async () => {
    const result = await runCore(
      task,
      {
        model: scriptedModel([{ kind: "ask_human", question: "May I edit the file?" }]),
        tool: recordingTool({ toolName: "unused", content: "unused" }),
      },
      { maxIterations: 3, maxToolCalls: 2 },
    );

    expect(result.status).toBe("awaiting_human");
    expect(result.question).toBe("May I edit the file?");
  });

  it("fails predictably when the iteration budget is exhausted", async () => {
    const result = await runCore(
      task,
      {
        model: scriptedModel([
          { kind: "call_tool", intent: { name: "read", arguments: {} } },
          { kind: "call_tool", intent: { name: "read", arguments: {} } },
        ]),
        tool: recordingTool({ toolName: "read", content: "same" }),
      },
      { maxIterations: 1, maxToolCalls: 3 },
    );

    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("budget_iterations");
  });

  it("rejects a no-op decision instead of spinning", async () => {
    const result = await runCore(
      task,
      {
        model: scriptedModel([{ kind: "no_op", reason: "no new work" }]),
        tool: recordingTool({ toolName: "unused", content: "unused" }),
      },
      { maxIterations: 3, maxToolCalls: 2 },
    );

    expect(result.status).toBe("failed");
    expect(result.error?.code).toBe("no_progress");
  });

  it("reports cancellation without running another step", async () => {
    const controller = new AbortController();
    controller.abort();
    let calls = 0;
    const model: ModelPort = {
      async decide(_state, _signal) {
        calls += 1;
        return { kind: "respond", content: "should not run" };
      },
    };

    const result = await runCore(
      task,
      { model, tool: recordingTool({ toolName: "unused", content: "unused" }) },
      { maxIterations: 3, maxToolCalls: 2 },
      controller.signal,
    );

    expect(result.status).toBe("cancelled");
    expect(calls).toBe(0);
  });

  it("creates isolated state for separate tasks", () => {
    const first = createInitialState({ id: "one", input: "first" });
    const second = createInitialState({ id: "two", input: "second" });

    first.messages.push({ role: "user", content: "changed" });

    expect(second.messages).toEqual([
      { role: "user", content: "second" },
    ]);
  });
});


import { describe, expect, it } from "vitest";

import { RuntimeEventRenderer } from "../src/tui/index.js";

describe("RuntimeEventRenderer", () => {
  it("renders streaming assistant output without duplicating the final message", () => {
    const renderer = new RuntimeEventRenderer();

    const first = renderer.render({ type: "assistant_delta", runId: "run-1", delta: "hello", timestamp: 1 });
    const second = renderer.render({ type: "run_completed", runId: "run-1", status: "complete", output: "hello", timestamp: 2 });

    expect(first).toBe("hello");
    expect(second).toBe("\n");
  });

  it("renders tool lifecycle and failures for a terminal UI", () => {
    const renderer = new RuntimeEventRenderer();

    expect(renderer.render({ type: "tool_started", runId: "run-1", toolCallId: "call-1", toolName: "read", timestamp: 1 })).toContain("read");
    expect(renderer.render({ type: "tool_completed", runId: "run-1", toolCallId: "call-1", toolName: "read", status: "success", result: "notes", timestamp: 2 })).toContain("notes");
    expect(renderer.render({ type: "run_failed", runId: "run-1", error: { code: "runtime_error", message: "failed" }, timestamp: 3 })).toContain("failed");
  });
});

import { describe, expect, it } from "vitest";

import { ContextManager, type ContextMessage } from "../src/context/manager.js";

describe("ContextManager", () => {
  it("keeps all messages when they fit the token budget", () => {
    const messages: ContextMessage[] = [
      { role: "system", content: "You are TinyCode." },
      { role: "user", content: "Inspect the project." },
    ];
    const manager = new ContextManager({ maxTokens: 100 });

    const snapshot = manager.fit(messages);

    expect(snapshot.messages).toEqual(messages);
    expect(snapshot.compacted).toBe(false);
  });

  it("compacts old messages while preserving the system and newest context", () => {
    const messages: ContextMessage[] = [
      { role: "system", content: "System rules" },
      { role: "user", content: "old request ".repeat(20) },
      { role: "assistant", content: "old answer ".repeat(20) },
      { role: "user", content: "latest request" },
    ];
    const manager = new ContextManager({ maxTokens: 25 });

    const snapshot = manager.fit(messages);

    expect(snapshot.compacted).toBe(true);
    expect(snapshot.messages[0]).toEqual(messages[0]);
    expect(snapshot.messages.at(-1)).toEqual(messages.at(-1));
    expect(snapshot.estimatedTokens).toBeLessThanOrEqual(25);
    expect(snapshot.messages.some((message) => message.content.includes("compacted"))).toBe(true);
  });

  it("validates maxTokens and charsPerToken options", () => {
    expect(() => new ContextManager({ maxTokens: 0 })).toThrow("maxTokens");
    expect(() => new ContextManager({ maxTokens: 1.5 })).toThrow("maxTokens");
    expect(() => new ContextManager({ maxTokens: 10, charsPerToken: 0 })).toThrow("charsPerToken");
    expect(() => new ContextManager({ maxTokens: 10, charsPerToken: -2 })).toThrow("charsPerToken");
    expect(() => new ContextManager({ maxTokens: 10, charsPerToken: Number.NaN })).toThrow("charsPerToken");
    expect(() => new ContextManager({ maxTokens: 10, charsPerToken: Number.POSITIVE_INFINITY })).toThrow("charsPerToken");
  });

  it("handles empty input and exact token-budget hits without compacting", () => {
    const manager = new ContextManager({ maxTokens: 4, charsPerToken: 4 });

    expect(manager.fit([])).toEqual({
      messages: [],
      estimatedTokens: 0,
      compacted: false,
    });

    const exact: ContextMessage[] = [
      { role: "user", content: "12345678" },
      { role: "assistant", content: "abcdefgh" },
    ];
    expect(manager.fit(exact)).toEqual({
      messages: exact,
      estimatedTokens: 4,
      compacted: false,
    });
  });

  it("enforces maxTokens cap even when system plus compaction marker would exceed a tight budget", () => {
    const manager = new ContextManager({ maxTokens: 10, charsPerToken: 4 });
    const snapshot = manager.fit([
      { role: "system", content: "System rules" },
      { role: "tool", content: "x".repeat(200) },
    ]);

    expect(snapshot.compacted).toBe(true);
    expect(snapshot.estimatedTokens).toBeLessThanOrEqual(10);
    expect(snapshot.messages[0]).toEqual({ role: "system", content: "System rules" });
    expect(snapshot.messages.at(-1)?.role).toBe("tool");
    expect(snapshot.messages.at(-1)?.content.length).toBe(28);
  });
});

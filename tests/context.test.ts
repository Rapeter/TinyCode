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
});

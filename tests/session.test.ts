import { appendFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { JsonlSessionStore } from "../src/session/store.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("JsonlSessionStore", () => {
  it("appends messages and reconstructs a session", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tinycode-session-"));
    temporaryDirectories.push(directory);
    const store = new JsonlSessionStore(directory);
    const session = await store.create("session-a", "Inspect the project");

    await store.appendMessage(session.sessionId, "user", "Inspect the project");
    await store.appendMessage(session.sessionId, "assistant", "I will inspect it.");

    const restored = await store.load(session.sessionId);

    expect(restored.header).toEqual(session);
    expect(restored.skippedTrailingCorruptLines).toBe(0);
    expect(restored.messages.map((message) => message.content)).toEqual([
      "Inspect the project",
      "I will inspect it.",
    ]);
  });

  it("ignores an incomplete final JSONL record during recovery", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tinycode-session-"));
    temporaryDirectories.push(directory);
    const store = new JsonlSessionStore(directory);
    const session = await store.create("session-b", "Recover me");
    await store.appendMessage(session.sessionId, "user", "Recover me");
    await appendFile(store.filePath(session.sessionId), "{\"type\":\"message\",\"content\":", "utf8");

    const restored = await store.load(session.sessionId);

    expect(restored.messages).toHaveLength(1);
    expect(restored.messages[0]?.content).toBe("Recover me");
    expect(restored.skippedTrailingCorruptLines).toBe(1);
  });

  it("recovers a truncated final JSONL record even when followed by a trailing newline", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tinycode-session-"));
    temporaryDirectories.push(directory);
    const store = new JsonlSessionStore(directory);
    const session = await store.create("session-c", "Recover with newline");
    await store.appendMessage(session.sessionId, "user", "Recover with newline");
    await appendFile(store.filePath(session.sessionId), "{\"type\":\"message\",\"content\":\n", "utf8");

    const restored = await store.load(session.sessionId);

    expect(restored.messages).toHaveLength(1);
    expect(restored.messages[0]?.content).toBe("Recover with newline");
    expect(restored.skippedTrailingCorruptLines).toBe(1);
  });

  it("throws on corrupted mid-file records and rejects unsafe session ids", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tinycode-session-"));
    temporaryDirectories.push(directory);
    const store = new JsonlSessionStore(directory);
    const session = await store.create("session-d", "Mid-file corruption");
    await appendFile(store.filePath(session.sessionId), "{corrupt-middle-line}\n", "utf8");
    await store.appendMessage(session.sessionId, "user", "After corruption");

    await expect(store.load(session.sessionId)).rejects.toThrow("Invalid JSONL record at line 2");
    expect(() => store.filePath("../escape")).toThrow("Unsafe session id");
  });
});

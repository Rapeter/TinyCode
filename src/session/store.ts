import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

export type SessionMessageRole = "system" | "user" | "assistant" | "tool";

export interface SessionHeader {
  type: "session";
  version: 1;
  sessionId: string;
  task: string;
  createdAt: number;
}

export interface SessionMessageRecord {
  type: "message";
  messageId: string;
  role: SessionMessageRole;
  content: string;
  timestamp: number;
}

export type SessionRecord = SessionHeader | SessionMessageRecord;

export interface RestoredSession {
  header: SessionHeader;
  records: SessionRecord[];
  messages: SessionMessageRecord[];
  skippedTrailingCorruptLines: number;
}

/** Append-only JSONL persistence for one TinyCode session per file. */
export class JsonlSessionStore {
  private readonly directory: string;

  constructor(directory: string) {
    this.directory = directory;
  }

  filePath(sessionId: string): string {
    assertSafeSessionId(sessionId);
    return join(this.directory, `${sessionId}.jsonl`);
  }

  async create(sessionId: string = randomUUID(), task = ""): Promise<SessionHeader> {
    const header: SessionHeader = {
      type: "session",
      version: 1,
      sessionId,
      task,
      createdAt: Date.now(),
    };
    await mkdir(this.directory, { recursive: true });
    await writeFile(this.filePath(sessionId), `${JSON.stringify(header)}\n`, { encoding: "utf8", flag: "wx" });
    return header;
  }

  async appendMessage(
    sessionId: string,
    role: SessionMessageRole,
    content: string,
  ): Promise<SessionMessageRecord> {
    const record: SessionMessageRecord = {
      type: "message",
      messageId: randomUUID(),
      role,
      content,
      timestamp: Date.now(),
    };
    await appendFile(this.filePath(sessionId), `${JSON.stringify(record)}\n`, "utf8");
    return record;
  }

  async load(sessionId: string): Promise<RestoredSession> {
    const text = await readFile(this.filePath(sessionId), "utf8");
    const lines = text.split(/\r?\n/);
    let lastNonEmptyIndex = -1;
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      if ((lines[index] ?? "").trim() !== "") {
        lastNonEmptyIndex = index;
        break;
      }
    }
    const records: SessionRecord[] = [];
    let skippedTrailingCorruptLines = 0;
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      if (line === undefined || line.trim() === "") {
        continue;
      }
      try {
        records.push(parseRecord(JSON.parse(line) as unknown));
      } catch (error) {
        if (index === lastNonEmptyIndex) {
          // A process can die while appending the final line (with or without
          // a trailing newline). Earlier lines remain authoritative.
          skippedTrailingCorruptLines += 1;
          break;
        }
        throw new Error(`Invalid JSONL record at line ${index + 1}`, { cause: error });
      }
    }
    const header = records[0];
    if (header === undefined || header.type !== "session") {
      throw new Error(`Session ${sessionId} has no valid header`);
    }
    if (header.sessionId !== sessionId) {
      throw new Error(`Session header mismatch: expected ${sessionId}`);
    }
    const messages = records.filter((record): record is SessionMessageRecord => record.type === "message");
    return { header, records, messages, skippedTrailingCorruptLines };
  }
}

function parseRecord(value: unknown): SessionRecord {
  if (!isRecord(value) || (value.type !== "session" && value.type !== "message")) {
    throw new Error("Unknown session record");
  }
  if (value.type === "session") {
    if (value.version !== 1 || typeof value.sessionId !== "string" || typeof value.task !== "string" || typeof value.createdAt !== "number") {
      throw new Error("Invalid session header");
    }
    return {
      type: "session",
      version: 1,
      sessionId: value.sessionId,
      task: value.task,
      createdAt: value.createdAt,
    };
  }
  if (
    typeof value.messageId !== "string" ||
    !isSessionRole(value.role) ||
    typeof value.content !== "string" ||
    typeof value.timestamp !== "number"
  ) {
    throw new Error("Invalid session message");
  }
  return {
    type: "message",
    messageId: value.messageId,
    role: value.role,
    content: value.content,
    timestamp: value.timestamp,
  };
}

function assertSafeSessionId(sessionId: string): void {
  if (!/^[a-zA-Z0-9_-]+$/.test(sessionId)) {
    throw new Error(`Unsafe session id: ${sessionId}`);
  }
}

function isSessionRole(value: unknown): value is SessionMessageRole {
  return value === "system" || value === "user" || value === "assistant" || value === "tool";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

import type { AgentTool } from "@earendil-works/pi-agent-core";

export type SubagentStatus = "queued" | "running" | "completed" | "failed" | "closed";

export interface SubagentContext {
  id: string;
  input: string;
  tools: AgentTool[];
  signal: AbortSignal;
}

export type SubagentRunner = (context: SubagentContext) => Promise<string>;

export interface SubagentSnapshot {
  id: string;
  input: string;
  status: SubagentStatus;
  output?: string;
  error?: string;
}

export interface SubagentManagerOptions {
  maxConcurrency: number;
  tools: readonly Pick<AgentTool, "name">[];
  runner: SubagentRunner;
}

interface AgentRecord extends SubagentSnapshot {
  controller: AbortController;
  promise: Promise<SubagentSnapshot>;
  resolve: (snapshot: SubagentSnapshot) => void;
  settled: boolean;
}

const readOnlyToolNames = new Set(["read", "grep", "find", "ls"]);

export class SubagentManager {
  private readonly maxConcurrency: number;
  private readonly tools: AgentTool[];
  private readonly runner: SubagentRunner;
  private readonly records = new Map<string, AgentRecord>();
  private readonly queue: string[] = [];
  private activeCount = 0;
  private sequence = 0;

  constructor(options: SubagentManagerOptions) {
    if (!Number.isInteger(options.maxConcurrency) || options.maxConcurrency < 1) {
      throw new Error("maxConcurrency must be a positive integer");
    }
    this.maxConcurrency = options.maxConcurrency;
    this.tools = options.tools
      .filter((tool) => readOnlyToolNames.has(tool.name))
      .map((tool) => tool as AgentTool);
    this.runner = options.runner;
  }

  spawn(input: string): string {
    const id = `agent-${++this.sequence}`;
    let resolve!: (snapshot: SubagentSnapshot) => void;
    const promise = new Promise<SubagentSnapshot>((settle) => {
      resolve = settle;
    });
    const record: AgentRecord = {
      id,
      input,
      status: "queued",
      controller: new AbortController(),
      promise,
      resolve,
      settled: false,
    };
    this.records.set(id, record);
    this.queue.push(id);
    this.pump();
    return id;
  }

  listAgents(): SubagentSnapshot[] {
    return [...this.records.values()].map(snapshotOf);
  }

  async wait(id: string): Promise<SubagentSnapshot> {
    return this.record(id).promise;
  }

  async close(id: string): Promise<void> {
    const record = this.record(id);
    if (record.status === "queued") {
      record.status = "closed";
      settle(record);
      return;
    }
    if (record.status === "running") {
      record.status = "closed";
      record.controller.abort();
    }
  }

  private pump(): void {
    while (this.activeCount < this.maxConcurrency) {
      const id = this.queue.shift();
      if (id === undefined) {
        return;
      }
      const record = this.records.get(id);
      if (record === undefined || record.status !== "queued") {
        continue;
      }
      record.status = "running";
      this.activeCount += 1;
      void this.execute(record);
    }
  }

  private async execute(record: AgentRecord): Promise<void> {
    try {
      const output = await this.runner({
        id: record.id,
        input: record.input,
        tools: [...this.tools],
        signal: record.controller.signal,
      });
      if (record.status !== "closed") {
        record.status = "completed";
        record.output = output;
      }
    } catch (error) {
      if (record.status !== "closed") {
        record.status = "failed";
        record.error = error instanceof Error ? error.message : String(error);
      }
    } finally {
      settle(record);
      this.activeCount -= 1;
      this.pump();
    }
  }

  private record(id: string): AgentRecord {
    const record = this.records.get(id);
    if (record === undefined) {
      throw new Error(`Unknown subagent: ${id}`);
    }
    return record;
  }
}

function settle(record: AgentRecord): void {
  if (record.settled) {
    return;
  }
  record.settled = true;
  record.resolve(snapshotOf(record));
}

function snapshotOf(record: AgentRecord): SubagentSnapshot {
  const snapshot: SubagentSnapshot = {
    id: record.id,
    input: record.input,
    status: record.status,
  };
  if (record.output !== undefined) {
    snapshot.output = record.output;
  }
  if (record.error !== undefined) {
    snapshot.error = record.error;
  }
  return snapshot;
}

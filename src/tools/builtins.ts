import { exec as execCallback } from "node:child_process";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { dirname, basename } from "node:path";
import { promisify } from "node:util";

import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { Type, type Static } from "@earendil-works/pi-ai";

import { collectFiles } from "./workspace.js";
import type { WorkspaceGuard } from "./workspace.js";

const exec = promisify(execCallback);
const MAX_READ_BYTES = 5 * 1024 * 1024;
const MAX_LINE_CHARS = 2000;
const MAX_TOOL_OUTPUT = 100_000;

const ReadParameters = Type.Object({
  path: Type.String(),
  offset: Type.Optional(Type.Integer({ minimum: 1 })),
  limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 2000 })),
});
type ReadParameters = Static<typeof ReadParameters>;

const WriteParameters = Type.Object({
  path: Type.String(),
  content: Type.String(),
});
type WriteParameters = Static<typeof WriteParameters>;

const EditParameters = Type.Object({
  path: Type.String(),
  oldText: Type.String(),
  newText: Type.String(),
  replaceAll: Type.Optional(Type.Boolean()),
});
type EditParameters = Static<typeof EditParameters>;

const BashParameters = Type.Object({
  command: Type.String(),
  cwd: Type.Optional(Type.String()),
  timeoutMs: Type.Optional(Type.Integer({ minimum: 1, maximum: 600_000 })),
});
type BashParameters = Static<typeof BashParameters>;

const GrepParameters = Type.Object({
  pattern: Type.String(),
  path: Type.Optional(Type.String()),
  include: Type.Optional(Type.String()),
  ignoreCase: Type.Optional(Type.Boolean()),
  maxResults: Type.Optional(Type.Integer({ minimum: 1, maximum: 1000 })),
});
type GrepParameters = Static<typeof GrepParameters>;

const FindParameters = Type.Object({
  pattern: Type.String(),
  path: Type.Optional(Type.String()),
});
type FindParameters = Static<typeof FindParameters>;

const LsParameters = Type.Object({
  path: Type.Optional(Type.String()),
  all: Type.Optional(Type.Boolean()),
});
type LsParameters = Static<typeof LsParameters>;

type ToolDetails = Record<string, unknown>;
type TextToolResult = AgentToolResult<ToolDetails>;

export function createReadTool(guard: WorkspaceGuard): AgentTool<typeof ReadParameters, ToolDetails> {
  return {
    name: "read",
    label: "Read file",
    description: "Read a bounded, line-numbered window from a workspace file.",
    parameters: ReadParameters,
    async execute(_toolCallId, params, signal) {
      ensureNotAborted(signal);
      const filePath = guard.resolve(params.path);
      const contents = await readFile(filePath);
      if (contents.byteLength > MAX_READ_BYTES) {
        throw new Error(`File is larger than ${MAX_READ_BYTES} bytes: ${params.path}`);
      }
      const lines = contents.toString("utf8").split(/\r?\n/);
      const offset = params.offset ?? 1;
      const limit = params.limit ?? 2000;
      const selected = lines.slice(offset - 1, offset - 1 + limit);
      const text = selected
        .map((line, index) => `${offset + index}|${line.slice(0, MAX_LINE_CHARS)}`)
        .join("\n");
      return textResult(text, { path: guard.relativePath(filePath), offset, limit });
    },
  };
}

export function createWriteTool(guard: WorkspaceGuard): AgentTool<typeof WriteParameters, ToolDetails> {
  return {
    name: "write",
    label: "Write file",
    description: "Create or replace a workspace file, creating parent directories when needed.",
    parameters: WriteParameters,
    async execute(_toolCallId, params, signal) {
      ensureNotAborted(signal);
      const filePath = guard.resolve(params.path, { allowMissing: true });
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(filePath, params.content, "utf8");
      return textResult(`Wrote ${Buffer.byteLength(params.content, "utf8")} bytes to ${guard.relativePath(filePath)}`, {
        path: guard.relativePath(filePath),
      });
    },
  };
}

export function createEditTool(guard: WorkspaceGuard): AgentTool<typeof EditParameters, ToolDetails> {
  return {
    name: "edit",
    label: "Edit file",
    description: "Replace an exact text match in a workspace file.",
    parameters: EditParameters,
    async execute(_toolCallId, params, signal) {
      ensureNotAborted(signal);
      const filePath = guard.resolve(params.path);
      const original = await readFile(filePath, "utf8");
      const matches = original.split(params.oldText).length - 1;
      if (matches === 0) {
        throw new Error(`oldText was not found in ${params.path}`);
      }
      if (matches > 1 && params.replaceAll !== true) {
        throw new Error(`oldText matched ${matches} times; provide replaceAll=true to replace all matches`);
      }
      const updated = params.replaceAll === true
        ? original.split(params.oldText).join(params.newText)
        : original.replace(params.oldText, params.newText);
      await writeFile(filePath, updated, "utf8");
      return textResult(`Edited ${guard.relativePath(filePath)} (${params.replaceAll === true ? matches : 1} replacement)`, {
        path: guard.relativePath(filePath),
        replacements: params.replaceAll === true ? matches : 1,
      });
    },
  };
}

export function createBashTool(guard: WorkspaceGuard): AgentTool<typeof BashParameters, ToolDetails> {
  return {
    name: "bash",
    label: "Run shell command",
    description: "Run a shell command inside the workspace with bounded output and timeout.",
    parameters: BashParameters,
    async execute(_toolCallId, params, signal) {
      ensureNotAborted(signal);
      const cwd = guard.resolve(params.cwd ?? ".");
      const timeout = Math.min(params.timeoutMs ?? 120_000, 600_000);
      try {
        const result = await exec(params.command, {
          cwd,
          timeout,
          maxBuffer: MAX_TOOL_OUTPUT,
          windowsHide: true,
        });
        const output = [result.stdout, result.stderr ? `stderr:\n${result.stderr}` : ""]
          .filter(Boolean)
          .join("\n")
          .slice(0, MAX_TOOL_OUTPUT);
        return textResult(output, { cwd: guard.relativePath(cwd), timeoutMs: timeout });
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : String(error), { cause: error });
      }
    },
  };
}

export function createGrepTool(guard: WorkspaceGuard): AgentTool<typeof GrepParameters, ToolDetails> {
  return {
    name: "grep",
    label: "Search file contents",
    description: "Search bounded workspace files with a regular expression.",
    parameters: GrepParameters,
    async execute(_toolCallId, params, signal) {
      ensureNotAborted(signal);
      const searchPath = guard.resolve(params.path ?? ".");
      const regex = new RegExp(params.pattern, params.ignoreCase === true ? "i" : "");
      const maxResults = params.maxResults ?? 100;
      const matches: string[] = [];
      for (const filePath of await collectFiles(searchPath)) {
        if (params.include !== undefined && !wildcardMatches(params.include, basename(filePath))) {
          continue;
        }
        const contents = await readFile(filePath);
        if (contents.byteLength > 1_000_000) {
          continue;
        }
        const lines = contents.toString("utf8").split(/\r?\n/);
        lines.forEach((line, index) => {
          if (matches.length < maxResults && regex.test(line)) {
            matches.push(`${guard.relativePath(filePath)}:${index + 1}:${line.slice(0, MAX_LINE_CHARS)}`);
          }
          regex.lastIndex = 0;
        });
        if (matches.length >= maxResults) {
          break;
        }
      }
      return textResult(matches.join("\n") || "No matches", { matches: matches.length, maxResults });
    },
  };
}

export function createFindTool(guard: WorkspaceGuard): AgentTool<typeof FindParameters, ToolDetails> {
  return {
    name: "find",
    label: "Find files",
    description: "Find workspace files by a simple wildcard name pattern.",
    parameters: FindParameters,
    async execute(_toolCallId, params, signal) {
      ensureNotAborted(signal);
      const searchPath = guard.resolve(params.path ?? ".");
      const files = await collectFiles(searchPath);
      const matches = files
        .filter((filePath) => wildcardMatches(params.pattern, basename(filePath)))
        .slice(0, 500)
        .map((filePath) => guard.relativePath(filePath));
      return textResult(matches.join("\n") || "No files found", { matches: matches.length });
    },
  };
}

export function createLsTool(guard: WorkspaceGuard): AgentTool<typeof LsParameters, ToolDetails> {
  return {
    name: "ls",
    label: "List directory",
    description: "List bounded entries in a workspace directory.",
    parameters: LsParameters,
    async execute(_toolCallId, params, signal) {
      ensureNotAborted(signal);
      const directory = guard.resolve(params.path ?? ".");
      const entries = await readdir(directory, { withFileTypes: true });
      const names = entries
        .filter((entry) => params.all === true || !entry.name.startsWith("."))
        .slice(0, 500)
        .map((entry) => `${entry.isDirectory() ? "d" : "f"} ${entry.name}`);
      return textResult(names.join("\n") || "(empty)", { entries: names.length });
    },
  };
}

function textResult(text: string, details: ToolDetails): TextToolResult {
  return {
    content: [{ type: "text", text }],
    details,
  };
}

function ensureNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) {
    throw new DOMException("The tool was cancelled", "AbortError");
  }
}

function wildcardMatches(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`^${escaped.replaceAll("*", ".*").replaceAll("?", ".")}$`, "i");
  return regex.test(value);
}

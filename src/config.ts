import { readFile } from "node:fs/promises";
import { join } from "node:path";

import type { McpServerConfig } from "./mcp/index.js";

export interface TinyCodeConfig {
  model?: string;
  sessionDirectory?: string;
  mcpServers?: McpServerConfig[];
  maxSubagents?: number;
}

export async function loadConfig(projectRoot: string): Promise<TinyCodeConfig> {
  let raw: string;
  try {
    raw = await readFile(join(projectRoot, ".tinycode", "config.json"), "utf8");
  } catch (error) {
    if (isNotFoundError(error)) {
      return {};
    }
    throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch (error) {
    throw new Error(".tinycode/config.json is not valid JSON", { cause: error });
  }
  if (!isRecord(value)) {
    throw new Error(".tinycode/config.json must contain a JSON object");
  }
  const config: TinyCodeConfig = {};
  if (value.model !== undefined) {
    if (typeof value.model !== "string" || value.model.trim() === "") {
      throw new Error(".tinycode/config.json 'model' must be a non-empty string");
    }
    config.model = value.model;
  }
  if (value.sessionDirectory !== undefined) {
    if (typeof value.sessionDirectory !== "string" || value.sessionDirectory.trim() === "") {
      throw new Error(".tinycode/config.json 'sessionDirectory' must be a non-empty string");
    }
    config.sessionDirectory = value.sessionDirectory;
  }
  if (value.mcpServers !== undefined) {
    if (!Array.isArray(value.mcpServers)) {
      throw new Error(".tinycode/config.json 'mcpServers' must be an array");
    }
    config.mcpServers = value.mcpServers.map(parseMcpServer);
  }
  if (value.maxSubagents !== undefined) {
    const maxSubagents = value.maxSubagents;
    if (typeof maxSubagents !== "number" || !Number.isInteger(maxSubagents) || maxSubagents < 1 || maxSubagents > 16) {
      throw new Error(".tinycode/config.json 'maxSubagents' must be an integer from 1 to 16");
    }
    config.maxSubagents = maxSubagents;
  }
  return config;
}

export function selectModel(
  cliModel: string | undefined,
  environmentModel: string | undefined,
  configModel: string | undefined,
  mockMode: boolean,
): string | undefined {
  void mockMode;
  return cliModel ?? environmentModel ?? configModel;
}

function isNotFoundError(value: unknown): boolean {
  return typeof value === "object" && value !== null && "code" in value && value.code === "ENOENT";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMcpServer(value: unknown, index: number): McpServerConfig {
  if (!isRecord(value) || typeof value.name !== "string" || typeof value.command !== "string") {
    throw new Error(`.tinycode/config.json 'mcpServers[${index}]' needs name and command strings`);
  }
  const config: McpServerConfig = { name: value.name, command: value.command };
  if (value.args !== undefined) {
    if (!Array.isArray(value.args) || !value.args.every((arg) => typeof arg === "string")) {
      throw new Error(`.tinycode/config.json 'mcpServers[${index}].args' must be a string array`);
    }
    config.args = value.args;
  }
  if (value.cwd !== undefined) {
    if (typeof value.cwd !== "string") {
      throw new Error(`.tinycode/config.json 'mcpServers[${index}].cwd' must be a string`);
    }
    config.cwd = value.cwd;
  }
  if (value.startupTimeoutMs !== undefined) {
    const startupTimeoutMs = value.startupTimeoutMs;
    if (typeof startupTimeoutMs !== "number" || !Number.isInteger(startupTimeoutMs) || startupTimeoutMs < 1) {
      throw new Error(`.tinycode/config.json 'mcpServers[${index}].startupTimeoutMs' must be positive`);
    }
    config.startupTimeoutMs = startupTimeoutMs;
  }
  return config;
}

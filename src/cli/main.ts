import { pathToFileURL } from "node:url";

import { formatHelp, parseArgs } from "./args.js";
import { ModelRegistry } from "../model/registry.js";
import { TinyCodeRuntime, type RuntimeTask } from "../runtime/runtime.js";

const VERSION = "0.1.0";

export interface CliIo {
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}

export interface CliDependencies {
  modelRegistry?: ModelRegistry;
}

export async function runCli(
  argv: readonly string[],
  io: CliIo = {
    stdout: (message) => process.stdout.write(`${message}\n`),
    stderr: (message) => process.stderr.write(`${message}\n`),
  },
  dependencies: CliDependencies = {},
): Promise<number> {
  try {
    const options = parseArgs(argv);
    if (options.help) {
      io.stdout(formatHelp());
      return 0;
    }
    if (options.version) {
      io.stdout(`tinycode ${VERSION}`);
      return 0;
    }
    if (options.prompt === undefined) {
      io.stderr("A prompt is required. Use --help for usage.");
      return 1;
    }

    const modelRegistry = dependencies.modelRegistry ?? new ModelRegistry();
    if (options.mock) {
      modelRegistry.enableMock();
    }

    const runtime = new TinyCodeRuntime({
      modelRegistry,
      systemPrompt: "You are TinyCode, a careful coding agent.",
    });
    const task: RuntimeTask = {
      id: `cli-${Date.now()}`,
      input: options.prompt,
    };
    if (options.model !== undefined) {
      task.model = options.model;
    }

    for await (const event of runtime.run(task)) {
      if (event.type === "run_completed") {
        io.stdout(event.output);
        return 0;
      }
      if (event.type === "run_failed") {
        io.stderr(event.error.message);
        return 1;
      }
      if (event.type === "run_cancelled") {
        io.stderr("The run was cancelled");
        return 130;
      }
    }

    io.stderr("The run ended without a terminal event");
    return 1;
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

const entrypoint = process.argv[1];
if (entrypoint !== undefined && import.meta.url === pathToFileURL(entrypoint).href) {
  process.exitCode = await runCli(process.argv.slice(2));
}

import { pathToFileURL } from "node:url";

import { formatHelp, parseArgs } from "./args.js";
import { selectModel } from "../config.js";
import { ModelRegistry } from "../model/registry.js";
import { bootstrapHarness } from "../runtime/bootstrap.js";
import type { RuntimeTask } from "../runtime/runtime.js";
import { RuntimeEventRenderer } from "../tui/index.js";

const VERSION = "0.1.0";

export interface CliIo {
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}

export interface CliDependencies {
  modelRegistry?: ModelRegistry;
  projectRoot?: string;
  userRoot?: string;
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

    const projectRoot = dependencies.projectRoot ?? process.cwd();
    const bootstrapOptions = {
      projectRoot,
      mock: options.mock,
      modelRegistry: dependencies.modelRegistry ?? new ModelRegistry(),
      ...(dependencies.userRoot === undefined ? {} : { userRoot: dependencies.userRoot }),
    };
    const harness = await bootstrapHarness(bootstrapOptions);
    const configuredModel = selectModel(
      options.model,
      options.mock ? undefined : process.env.TINYCODE_MODEL,
      options.mock ? undefined : harness.config.model,
      options.mock,
    );
    const task: RuntimeTask = {
      id: `cli-${Date.now()}`,
      input: options.prompt,
    };
    if (configuredModel !== undefined) {
      task.model = configuredModel;
    }

    const renderer = new RuntimeEventRenderer({ streamAssistant: false });
    for await (const event of harness.runtime.run(task)) {
      const rendered = renderer.render(event);
      if (rendered.length > 0) {
        io.stdout(rendered);
      }
      if (event.type === "run_completed") {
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

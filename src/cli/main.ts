import { pathToFileURL } from "node:url";

import { formatHelp, parseArgs } from "./args.js";

const VERSION = "0.1.0";

export interface CliIo {
  stdout: (message: string) => void;
  stderr: (message: string) => void;
}

export function runCli(
  argv: readonly string[],
  io: CliIo = {
    stdout: (message) => process.stdout.write(`${message}\n`),
    stderr: (message) => process.stderr.write(`${message}\n`),
  },
): number {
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

    io.stdout(
      `TinyCode prompt received${options.mock ? " in mock mode" : ""}: ${options.prompt}`,
    );
    return 0;
  } catch (error) {
    io.stderr(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

const entrypoint = process.argv[1];
if (entrypoint !== undefined && import.meta.url === pathToFileURL(entrypoint).href) {
  process.exitCode = runCli(process.argv.slice(2));
}


export interface CliOptions {
  help: boolean;
  version: boolean;
  mock: boolean;
  prompt?: string;
  model?: string;
}

export function parseArgs(argv: readonly string[]): CliOptions {
  const options: CliOptions = {
    help: false,
    version: false,
    mock: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === undefined) {
      break;
    }
    switch (argument) {
      case "-h":
      case "--help":
        options.help = true;
        break;
      case "-v":
      case "--version":
        options.version = true;
        break;
      case "--mock":
        options.mock = true;
        break;
      case "-p":
      case "--prompt": {
        const prompt = argv[index + 1];
        if (prompt === undefined || prompt.startsWith("-")) {
          throw new Error(`${argument} requires a prompt`);
        }
        options.prompt = prompt;
        index += 1;
        break;
      }
      case "--model": {
        const model = argv[index + 1];
        if (model === undefined || model.startsWith("-")) {
          throw new Error("--model requires a provider/model reference");
        }
        options.model = model;
        index += 1;
        break;
      }
      default:
        if (argument?.startsWith("-")) {
          throw new Error(`Unknown option: ${argument}`);
        }
        options.prompt = options.prompt
          ? `${options.prompt} ${argument}`
          : argument;
    }
  }

  return options;
}

export function formatHelp(): string {
  return [
    "TinyCode — a small TypeScript coding-agent harness",
    "",
    "Usage:",
    "  tinycode --mock -p \"inspect the workspace\"",
    "  tinycode --model provider/model -p \"fix the failing test\"",
    "",
    "Options:",
    "  -p, --prompt <text>  Run one prompt",
    "      --mock          Use the deterministic offline model",
    "      --model <ref>   Select provider/model",
    "  -h, --help           Show this help",
    "  -v, --version        Show the version",
  ].join("\n");
}

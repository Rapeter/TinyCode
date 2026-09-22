import { describe, expect, it } from "vitest";

import { formatHelp, parseArgs } from "../src/cli/args.js";

describe("CLI argument parser", () => {
  it("parses a mock prompt", () => {
    expect(parseArgs(["--mock", "-p", "inspect the workspace"])).toEqual({
      help: false,
      version: false,
      mock: true,
      prompt: "inspect the workspace",
    });
  });

  it("returns help and version flags without a prompt", () => {
    expect(parseArgs(["--help"])).toEqual({
      help: true,
      version: false,
      mock: false,
    });
    expect(parseArgs(["--version"])).toEqual({
      help: false,
      version: true,
      mock: false,
    });
  });

  it("describes the supported entry points", () => {
    const help = formatHelp();
    expect(help).toContain("tinycode --mock -p");
    expect(help).toContain("--version");
  });
});


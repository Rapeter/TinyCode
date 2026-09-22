import { describe, expect, it } from "vitest";

import { runCli } from "../src/cli/main.js";

describe("CLI runtime entry point", () => {
  it("runs a prompt through the offline mock model", async () => {
    const stdout: string[] = [];
    const stderr: string[] = [];

    const exitCode = await runCli(["--mock", "-p", "say hello"], {
      stdout: (message) => stdout.push(message),
      stderr: (message) => stderr.push(message),
    });

    expect(exitCode).toBe(0);
    expect(stdout.join("\n")).toContain("Mock response");
    expect(stderr).toEqual([]);
  });
});


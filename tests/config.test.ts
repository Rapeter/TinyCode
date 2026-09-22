import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { loadConfig, selectModel } from "../src/config.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("TinyCode config", () => {
  it("selects model in CLI, environment, config, then mock order", () => {
    expect(selectModel("cli/provider", "env/provider", "config/provider", true)).toBe("cli/provider");
    expect(selectModel(undefined, "env/provider", "config/provider", true)).toBe("env/provider");
    expect(selectModel(undefined, undefined, "config/provider", true)).toBe("config/provider");
    expect(selectModel(undefined, undefined, undefined, true)).toBeUndefined();
  });

  it("loads project config and tolerates a missing config file", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "tinycode-config-"));
    temporaryDirectories.push(projectRoot);
    expect(await loadConfig(projectRoot)).toEqual({});
    await mkdir(join(projectRoot, ".tinycode"), { recursive: true });
    await writeFile(join(projectRoot, ".tinycode", "config.json"), "{\"model\":\"provider/model\"}", "utf8");

    expect(await loadConfig(projectRoot)).toEqual({ model: "provider/model" });
  });
});

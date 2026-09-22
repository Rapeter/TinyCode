import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { bootstrapHarness } from "../src/runtime/bootstrap.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("bootstrapHarness", () => {
  it("assembles model, skills, tools, permissions, runtime, and sessions", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "tinycode-bootstrap-"));
    temporaryDirectories.push(projectRoot);
    await mkdir(join(projectRoot, ".tinycode", "skills", "review"), { recursive: true });
    await writeFile(
      join(projectRoot, ".tinycode", "skills", "review", "SKILL.md"),
      "---\nname: review\ndescription: Review changes\n---\nReview instructions\n",
      "utf8",
    );

    const harness = await bootstrapHarness({ projectRoot, mock: true });

    expect(harness.modelRegistry.resolve()).toMatchObject({ provider: "mock", id: "tinycode-mock" });
    expect(harness.toolRegistry.names()).toEqual(["read", "write", "edit", "bash", "grep", "find", "ls"]);
    expect(harness.tools.map((tool) => tool.name)).toContain("load_skill");
    expect(harness.systemPrompt).toContain("review: Review changes");
  });
});

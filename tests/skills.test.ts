import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { SkillRegistry, createLoadSkillTool } from "../src/skills/index.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe("SkillRegistry", () => {
  it("discovers project and user skills with project precedence", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "tinycode-skills-project-"));
    const userRoot = await mkdtemp(join(tmpdir(), "tinycode-skills-user-"));
    temporaryDirectories.push(projectRoot, userRoot);
    await mkdir(join(projectRoot, ".tinycode", "skills", "review"), { recursive: true });
    await mkdir(join(userRoot, ".tinycode", "skills", "review"), { recursive: true });
    await mkdir(join(userRoot, ".tinycode", "skills", "shell"), { recursive: true });
    await writeFile(
      join(projectRoot, ".tinycode", "skills", "review", "SKILL.md"),
      "---\nname: review\ndescription: Review project changes\n---\nProject instructions\n",
      "utf8",
    );
    await writeFile(
      join(userRoot, ".tinycode", "skills", "review", "SKILL.md"),
      "---\nname: review\ndescription: User review instructions\n---\nUser instructions\n",
      "utf8",
    );
    await writeFile(
      join(userRoot, ".tinycode", "skills", "shell", "SKILL.md"),
      "---\nname: shell\ndescription: Safe shell guidance\n---\nShell instructions\n",
      "utf8",
    );

    const registry = new SkillRegistry(projectRoot, userRoot);
    const summaries = await registry.discover();

    expect(summaries.map((skill) => skill.name)).toEqual(["review", "shell"]);
    expect(summaries.find((skill) => skill.name === "review")?.description).toBe("Review project changes");
    expect(registry.systemPromptSection()).toContain("review: Review project changes");
  });

  it("loads full skill content only through the load_skill tool", async () => {
    const projectRoot = await mkdtemp(join(tmpdir(), "tinycode-skills-load-"));
    temporaryDirectories.push(projectRoot);
    await mkdir(join(projectRoot, ".tinycode", "skills", "review"), { recursive: true });
    await writeFile(
      join(projectRoot, ".tinycode", "skills", "review", "SKILL.md"),
      "---\nname: review\ndescription: Review project changes\n---\nFull review instructions\n",
      "utf8",
    );
    const registry = new SkillRegistry(projectRoot, join(projectRoot, "user"));
    await registry.discover();
    const tool = createLoadSkillTool(registry);

    const result = await tool.execute("call-1", { name: "review" }, new AbortController().signal);

    expect(result.content[0]).toMatchObject({ type: "text", text: expect.stringContaining("Full review instructions") });
  });
});

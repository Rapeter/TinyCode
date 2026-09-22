import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { WorkspaceGuard } from "../src/tools/workspace.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("WorkspaceGuard", () => {
  it("resolves existing and missing paths inside the project root", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-workspace-"));
    temporaryDirectories.push(root);
    await mkdir(join(root, "src"));
    await writeFile(join(root, "src", "index.ts"), "export {}\n");
    const guard = new WorkspaceGuard(root);

    expect(guard.resolve("src/index.ts")).toBe(join(root, "src", "index.ts"));
    expect(guard.resolve("src/new.ts", { allowMissing: true })).toBe(join(root, "src", "new.ts"));
  });

  it("rejects traversal and absolute paths outside the project root", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-workspace-"));
    const outside = await mkdtemp(join(tmpdir(), "tinycode-outside-"));
    temporaryDirectories.push(root, outside);
    const guard = new WorkspaceGuard(root);

    expect(() => guard.resolve("../outside.txt")).toThrow("outside the workspace");
    expect(() => guard.resolve(outside)).toThrow("outside the workspace");
  });
});


import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { ToolRegistry } from "../src/tools/index.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

function resultText(result: { content: Array<{ type: string; text?: string }> }): string {
  return result.content
    .filter((block): block is { type: "text"; text: string } => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("\n");
}

describe("built-in tools", () => {
  it("provides all seven tools", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-tools-"));
    temporaryDirectories.push(root);
    const registry = new ToolRegistry(root);

    expect(registry.names()).toEqual(["read", "write", "edit", "bash", "grep", "find", "ls"]);
  });

  it("writes, reads, and edits a file with bounded output", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-tools-"));
    temporaryDirectories.push(root);
    const registry = new ToolRegistry(root);
    const write = registry.get("write");
    const read = registry.get("read");
    const edit = registry.get("edit");

    await write.execute("write-1", { path: "notes.txt", content: "one\ntwo\nthree\n" });
    const page = await read.execute("read-1", { path: "notes.txt", offset: 2, limit: 1 });
    expect(resultText(page)).toContain("2|two");

    await edit.execute("edit-1", {
      path: "notes.txt",
      oldText: "two",
      newText: "TWO",
    });
    await expect(readFile(join(root, "notes.txt"), "utf8")).resolves.toBe("one\nTWO\nthree\n");
  });

  it("searches files and lists directory entries", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-tools-"));
    temporaryDirectories.push(root);
    const registry = new ToolRegistry(root);
    await registry.get("write").execute("write-1", { path: "src/index.ts", content: "export const answer = 42;\n" });
    await registry.get("write").execute("write-2", { path: "README.md", content: "answer\n" });

    const grep = await registry.get("grep").execute("grep-1", { pattern: "answer", path: "." });
    const find = await registry.get("find").execute("find-1", { pattern: "*.ts", path: "." });
    const ls = await registry.get("ls").execute("ls-1", { path: "." });

    expect(resultText(grep).replaceAll("\\", "/")).toContain("src/index.ts:1");
    expect(resultText(find).replaceAll("\\", "/")).toContain("src/index.ts");
    expect(resultText(ls)).toContain("README.md");
  });

  it("runs a bounded command through the workspace cwd", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-tools-"));
    temporaryDirectories.push(root);
    const registry = new ToolRegistry(root);
    const nodeExecutable = process.execPath.includes(" ") ? `"${process.execPath}"` : process.execPath;

    const result = await registry.get("bash").execute("bash-1", {
      command: `${nodeExecutable} -e "process.stdout.write('ok')"`,
    });

    expect(resultText(result)).toContain("ok");
  });
});

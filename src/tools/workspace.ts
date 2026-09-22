import { existsSync, realpathSync } from "node:fs";
import { lstat, readdir } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

export class WorkspaceGuard {
  readonly root: string;

  constructor(projectRoot: string) {
    this.root = realpathSync(projectRoot);
  }

  resolve(inputPath: string, options: { allowMissing?: boolean } = {}): string {
    const candidate = isAbsolute(inputPath)
      ? resolve(inputPath)
      : resolve(this.root, inputPath);
    assertInside(this.root, candidate);

    if (existsSync(candidate)) {
      const resolvedPath = realpathSync(candidate);
      assertInside(this.root, resolvedPath);
      return resolvedPath;
    }

    if (options.allowMissing !== true) {
      throw new Error(`Path does not exist: ${inputPath}`);
    }

    const existingParent = findExistingParent(candidate);
    assertInside(this.root, realpathSync(existingParent));
    return candidate;
  }

  relativePath(absolutePath: string): string {
    const value = relative(this.root, absolutePath);
    return value === "" ? "." : value;
  }
}

export async function collectFiles(startPath: string): Promise<string[]> {
  const stats = await lstat(startPath);
  if (stats.isFile()) {
    return [startPath];
  }
  if (!stats.isDirectory()) {
    return [];
  }

  const files: string[] = [];
  const entries = await readdir(startPath, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink() || entry.name === ".git" || entry.name === "node_modules") {
      continue;
    }
    const childPath = join(startPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(childPath)));
    } else if (entry.isFile()) {
      files.push(childPath);
    }
  }
  return files;
}

function assertInside(root: string, candidate: string): void {
  const rootWithSeparator = root.endsWith(sep) ? root : `${root}${sep}`;
  if (candidate !== root && !candidate.startsWith(rootWithSeparator)) {
    throw new Error(`Path is outside the workspace: ${candidate}`);
  }
}

function findExistingParent(candidate: string): string {
  let current = dirname(candidate);
  while (!existsSync(current)) {
    const parent = dirname(current);
    if (parent === current) {
      throw new Error(`Could not find an existing parent for: ${candidate}`);
    }
    current = parent;
  }
  return current;
}


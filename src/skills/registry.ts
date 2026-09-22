import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

export type SkillScope = "project" | "user";

export interface SkillSummary {
  name: string;
  description: string;
  scope: SkillScope;
  path: string;
}

export interface SkillDocument extends SkillSummary {
  content: string;
}

interface SkillMetadata {
  name?: string;
  description?: string;
}

export class SkillRegistry {
  private readonly projectRoot: string;
  private readonly userRoot: string;
  private skills = new Map<string, SkillSummary>();

  constructor(projectRoot: string, userRoot = process.env.USERPROFILE ?? process.env.HOME ?? ".") {
    this.projectRoot = projectRoot;
    this.userRoot = userRoot;
  }

  async discover(): Promise<SkillSummary[]> {
    const discovered = [
      ...(await discoverScope(join(this.userRoot, ".tinycode", "skills"), "user")),
      ...(await discoverScope(join(this.projectRoot, ".tinycode", "skills"), "project")),
    ];
    const byName = new Map<string, SkillSummary>();
    for (const skill of discovered) {
      byName.set(skill.name, skill);
    }
    this.skills = new Map([...byName.entries()].sort(([left], [right]) => left.localeCompare(right)));
    return [...this.skills.values()];
  }

  summaries(): SkillSummary[] {
    return [...this.skills.values()];
  }

  systemPromptSection(): string {
    if (this.skills.size === 0) {
      return "Available skills: none";
    }
    return [
      "Available skills (load the full instructions with load_skill only when needed):",
      ...[...this.skills.values()].map((skill) => `- ${skill.name}: ${skill.description}`),
    ].join("\n");
  }

  async load(name: string): Promise<SkillDocument> {
    let summary = this.skills.get(name);
    if (summary === undefined) {
      await this.discover();
      summary = this.skills.get(name);
    }
    if (summary === undefined) {
      throw new Error(`Unknown skill: ${name}`);
    }
    const raw = await readFile(summary.path, "utf8");
    const parsed = parseSkillFile(raw, name, summary.scope, summary.path);
    return { ...parsed, content: parsed.content };
  }
}

async function discoverScope(directory: string, scope: SkillScope): Promise<SkillSummary[]> {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (isNotFoundError(error)) {
      return [];
    }
    throw error;
  }
  const skills: SkillSummary[] = [];
  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (!entry.isDirectory()) {
      continue;
    }
    const path = join(directory, entry.name, "SKILL.md");
    try {
      const raw = await readFile(path, "utf8");
      skills.push(parseSkillFile(raw, entry.name, scope, path));
    } catch (error) {
      if (!isNotFoundError(error)) {
        throw error;
      }
    }
  }
  return skills;
}

function parseSkillFile(raw: string, fallbackName: string, scope: SkillScope, path: string): SkillDocument {
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  const metadata = parseMetadata(frontmatter?.[1] ?? "");
  const content = frontmatter === null ? raw.trim() : raw.slice(frontmatter[0].length).trim();
  const name = metadata.name ?? fallbackName;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(name)) {
    throw new Error(`Invalid skill name: ${name}`);
  }
  const description = metadata.description ?? firstDescription(content, name);
  return { name, description, scope, path, content };
}

function parseMetadata(text: string): SkillMetadata {
  const metadata: SkillMetadata = {};
  for (const line of text.split(/\r?\n/)) {
    const separator = line.indexOf(":");
    if (separator < 0) {
      continue;
    }
    const key = line.slice(0, separator).trim();
    const value = line.slice(separator + 1).trim().replace(/^['"]|['"]$/g, "");
    if (key === "name") {
      metadata.name = value;
    } else if (key === "description") {
      metadata.description = value;
    }
  }
  return metadata;
}

function firstDescription(content: string, name: string): string {
  const line = content.split(/\r?\n/).find((candidate) => candidate.trim().length > 0);
  return line?.replace(/^#+\s*/, "").trim() || `Instructions for ${name}`;
}

function isNotFoundError(value: unknown): boolean {
  return typeof value === "object" && value !== null && "code" in value && value.code === "ENOENT";
}

import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { Type } from "@earendil-works/pi-ai";
import type { Static } from "@earendil-works/pi-ai";

import type { SkillRegistry } from "./registry.js";

const LoadSkillParameters = Type.Object({ name: Type.String({ minLength: 1 }) });
type LoadSkillParameters = Static<typeof LoadSkillParameters>;

export function createLoadSkillTool(registry: SkillRegistry): AgentTool<typeof LoadSkillParameters, { name: string }> {
  return {
    name: "load_skill",
    label: "Load skill",
    description: "Load the full instructions for one discovered TinyCode skill.",
    parameters: LoadSkillParameters,
    async execute(_toolCallId, params, signal): Promise<AgentToolResult<{ name: string }>> {
      if (signal?.aborted === true) {
        throw new Error("Skill loading was cancelled");
      }
      const skill = await registry.load(params.name);
      return {
        content: [{ type: "text", text: `# ${skill.name}\n\n${skill.content}` }],
        details: { name: skill.name },
      };
    },
  };
}

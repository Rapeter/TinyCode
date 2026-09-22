import type { AgentTool, AgentToolResult } from "@earendil-works/pi-agent-core";
import { Type } from "@earendil-works/pi-ai";
import type { Static } from "@earendil-works/pi-ai";
import type { TSchema } from "typebox";

import type { SubagentManager } from "./manager.js";

const SpawnParameters = Type.Object({ input: Type.String({ minLength: 1 }) });
const AgentIdParameters = Type.Object({ id: Type.String({ minLength: 1 }) });
type SpawnParameters = Static<typeof SpawnParameters>;
type AgentIdParameters = Static<typeof AgentIdParameters>;
type SubagentDetails = { operation: string };

export function createSubagentTools(manager: SubagentManager): AgentTool[] {
  return [
    createTool("spawn_agent", "Start a read-only subagent.", SpawnParameters, async (params) => {
      const id = manager.spawn(params.input);
      return textResult(`Started subagent ${id}`, { operation: "spawn" });
    }),
    createTool("list_agents", "List subagent status.", Type.Object({}), async () => {
      return textResult(JSON.stringify(manager.listAgents()), { operation: "list" });
    }),
    createTool("wait_agent", "Wait for a subagent to finish.", AgentIdParameters, async (params) => {
      return textResult(JSON.stringify(await manager.wait(params.id)), { operation: "wait" });
    }),
    createTool("close_agent", "Cancel a subagent.", AgentIdParameters, async (params) => {
      await manager.close(params.id);
      return textResult(`Closed subagent ${params.id}`, { operation: "close" });
    }),
  ];
}

function createTool<TParameters extends TSchema>(
  name: string,
  description: string,
  parameters: TParameters,
  execute: (params: Static<TParameters>) => Promise<AgentToolResult<SubagentDetails>>,
): AgentTool<TParameters, SubagentDetails> {
  return {
    name,
    label: name,
    description,
    parameters,
    async execute(_toolCallId, params): Promise<AgentToolResult<SubagentDetails>> {
      return execute(params);
    },
  };
}

function textResult(text: string, details: SubagentDetails): AgentToolResult<SubagentDetails> {
  return { content: [{ type: "text", text }], details };
}

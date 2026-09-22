import {
  type AgentCore,
  type AgentState,
  type CoreRunResult,
  type ModelPort,
  type RunBudget,
  type RunErrorCode,
  type Task,
  type ToolPort,
} from "./contracts.js";

export function createInitialState(task: Task): AgentState {
  return {
    task,
    messages: [{ role: "user", content: task.input }],
    observations: [],
    iteration: 0,
    toolCalls: 0,
  };
}

export function createAgentCore(model: ModelPort): AgentCore {
  return {
    step(state, signal) {
      if (signal.aborted) {
        throw new DOMException("The agent run was cancelled", "AbortError");
      }
      return model.decide(state, signal);
    },
  };
}

function failure(
  state: AgentState,
  code: RunErrorCode,
  message: string,
): CoreRunResult {
  return {
    status: code === "cancelled" ? "cancelled" : "failed",
    state,
    error: { code, message },
  };
}

export async function runCore(
  task: Task,
  dependencies: { model: ModelPort; tool: ToolPort },
  budget: RunBudget,
  signal: AbortSignal = new AbortController().signal,
): Promise<CoreRunResult> {
  const state = createInitialState(task);
  const core = createAgentCore(dependencies.model);

  while (true) {
    if (signal.aborted) {
      return failure(state, "cancelled", "The agent run was cancelled");
    }
    if (state.iteration >= budget.maxIterations) {
      return failure(
        state,
        "budget_iterations",
        `The run exceeded the ${budget.maxIterations}-iteration budget`,
      );
    }

    state.iteration += 1;
    let decision;
    try {
      decision = await core.step(state, signal);
    } catch (error) {
      if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        return failure(state, "cancelled", "The agent run was cancelled");
      }
      return failure(
        state,
        "runtime_error",
        error instanceof Error ? error.message : String(error),
      );
    }

    switch (decision.kind) {
      case "respond":
        state.messages.push({ role: "assistant", content: decision.content });
        return { status: "complete", state, output: decision.content };
      case "ask_human":
        return {
          status: "awaiting_human",
          state,
          question: decision.question,
        };
      case "no_op":
        return failure(
          state,
          "no_progress",
          `The model made no progress: ${decision.reason}`,
        );
      case "call_tool": {
        if (state.toolCalls >= budget.maxToolCalls) {
          return failure(
            state,
            "budget_tools",
            `The run exceeded the ${budget.maxToolCalls}-tool-call budget`,
          );
        }

        state.toolCalls += 1;
        try {
          const observation = await dependencies.tool.execute(decision.intent, signal);
          state.observations.push(observation);
          state.messages.push({ role: "tool", content: observation.content });
        } catch (error) {
          if (signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
            return failure(state, "cancelled", "The agent run was cancelled");
          }
          return failure(
            state,
            "runtime_error",
            error instanceof Error ? error.message : String(error),
          );
        }
        break;
      }
    }
  }
}


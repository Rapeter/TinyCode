export type MessageRole = "user" | "assistant" | "tool";

export interface CoreMessage {
  role: MessageRole;
  content: string;
}

export interface Task {
  id: string;
  input: string;
}

export interface ToolIntent {
  name: string;
  arguments: Record<string, unknown>;
}

export interface Observation {
  toolName: string;
  content: string;
  details?: Record<string, unknown>;
}

export type Decision =
  | { kind: "respond"; content: string }
  | { kind: "call_tool"; intent: ToolIntent }
  | { kind: "ask_human"; question: string }
  | { kind: "no_op"; reason: string };

export interface AgentState {
  task: Task;
  messages: CoreMessage[];
  observations: Observation[];
  iteration: number;
  toolCalls: number;
}

export interface ModelPort {
  decide(state: AgentState, signal: AbortSignal): Promise<Decision>;
}

export interface ToolPort {
  execute(intent: ToolIntent, signal: AbortSignal): Promise<Observation>;
}

export interface AgentCore {
  step(state: AgentState, signal: AbortSignal): Promise<Decision>;
}

export interface RunBudget {
  maxIterations: number;
  maxToolCalls: number;
}

export type RunErrorCode =
  | "budget_iterations"
  | "budget_tools"
  | "no_progress"
  | "runtime_error"
  | "cancelled";

export interface CoreRunResult {
  status: "complete" | "awaiting_human" | "failed" | "cancelled";
  state: AgentState;
  output?: string;
  question?: string;
  error?: {
    code: RunErrorCode;
    message: string;
  };
}


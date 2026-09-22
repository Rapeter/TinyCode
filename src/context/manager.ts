export interface ContextMessage {
  role: string;
  content: string;
}

export interface ContextManagerOptions {
  maxTokens: number;
  charsPerToken?: number;
}

export interface ContextSnapshot {
  messages: ContextMessage[];
  estimatedTokens: number;
  compacted: boolean;
}

/**
 * A deterministic, provider-independent context budget. This is deliberately
 * an estimate: a real provider tokenizer can be added at the Runtime edge
 * without making Core or persistence depend on a model SDK.
 */
export class ContextManager {
  private readonly maxTokens: number;
  private readonly charsPerToken: number;

  constructor(options: ContextManagerOptions) {
    if (!Number.isInteger(options.maxTokens) || options.maxTokens < 1) {
      throw new Error("maxTokens must be a positive integer");
    }
    this.maxTokens = options.maxTokens;
    this.charsPerToken = options.charsPerToken ?? 4;
  }

  estimateTokens(value: string | ContextMessage): number {
    const text = typeof value === "string" ? value : value.content;
    if (text.length === 0) {
      return 0;
    }
    return Math.max(1, Math.ceil(text.length / this.charsPerToken));
  }

  fit(messages: readonly ContextMessage[]): ContextSnapshot {
    const original = messages.map((message) => ({ ...message }));
    const originalTokens = this.totalTokens(original);
    if (originalTokens <= this.maxTokens) {
      return { messages: original, estimatedTokens: originalTokens, compacted: false };
    }

    const marker: ContextMessage = {
      role: "system",
      content: "Earlier context was compacted to stay within the token budget.",
    };
    const system = original[0]?.role === "system" ? original[0] : undefined;
    const retained: ContextMessage[] = [];
    let used = this.totalTokens(system === undefined ? [marker] : [system, marker]);

    for (let index = original.length - 1; index >= 0; index -= 1) {
      const message = original[index];
      if (message === undefined || message === system) {
        continue;
      }
      const remaining = this.maxTokens - used;
      if (remaining <= 0) {
        break;
      }
      const maxChars = remaining * this.charsPerToken;
      const content = message.content.slice(0, maxChars);
      if (content.length === 0) {
        continue;
      }
      const candidate = { role: message.role, content };
      const candidateTokens = this.estimateTokens(candidate);
      if (candidateTokens > remaining) {
        break;
      }
      retained.unshift(candidate);
      used += candidateTokens;
    }

    const compactedMessages = system === undefined
      ? [marker, ...retained]
      : [system, marker, ...retained];
    return {
      messages: compactedMessages,
      estimatedTokens: this.totalTokens(compactedMessages),
      compacted: true,
    };
  }

  private totalTokens(messages: readonly ContextMessage[]): number {
    return messages.reduce((total, message) => total + this.estimateTokens(message), 0);
  }
}

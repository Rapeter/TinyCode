import type { StreamFn } from "@earendil-works/pi-agent-core";
import {
  fauxAssistantMessage,
  fauxProvider,
  type Api,
  type FauxProviderHandle,
  type FauxResponseStep,
  type Model,
  type MutableModels,
} from "@earendil-works/pi-ai";
import { builtinModels } from "@earendil-works/pi-ai/providers/all";

export interface ModelRef {
  provider?: string;
  model?: string;
}

export type ModelSelector = ModelRef | string;

export class ModelNotConfiguredError extends Error {
  readonly code = "model_not_configured";

  constructor(selector: string) {
    super(
      `Model '${selector}' is not configured. Use --mock or configure a provider/model and its credentials.`,
    );
    this.name = "ModelNotConfiguredError";
  }
}

export interface ModelRegistryOptions {
  models?: MutableModels;
  outputCap?: number;
}

export class ModelRegistry {
  readonly models: MutableModels;
  readonly streamFn: StreamFn;
  private readonly outputCap: number;
  private mock?: FauxProviderHandle;

  constructor(options: ModelRegistryOptions = {}) {
    this.models = options.models ?? builtinModels();
    this.outputCap = options.outputCap ?? 4096;
    this.streamFn = (model, context, streamOptions) => {
      const optionsWithCap = {
        ...streamOptions,
        maxTokens: Math.min(streamOptions?.maxTokens ?? this.outputCap, this.outputCap),
      };
      return this.models.streamSimple(model, context, optionsWithCap);
    };
  }

  enableMock(responses: FauxResponseStep[] = [fauxAssistantMessage("Mock response")]): Model<Api> {
    if (this.mock === undefined) {
      this.mock = fauxProvider({
        provider: "mock",
        api: "mock",
        models: [
          {
            id: "tinycode-mock",
            name: "TinyCode Mock",
            contextWindow: 16_384,
            maxTokens: 4096,
          },
        ],
      });
      this.models.setProvider(this.mock.provider);
    }

    this.mock.setResponses(responses);
    return this.mock.getModel() as Model<Api>;
  }

  resolve(selector?: ModelSelector): Model<Api> {
    if (selector === undefined) {
      if (this.mock !== undefined) {
        return this.mock.getModel() as Model<Api>;
      }
      throw new ModelNotConfiguredError("default");
    }

    const ref = normalizeSelector(selector);
    if (ref.provider === undefined || ref.model === undefined) {
      throw new ModelNotConfiguredError(selectorToString(selector));
    }

    const model = this.models.getModel(ref.provider, ref.model);
    if (model === undefined) {
      throw new ModelNotConfiguredError(`${ref.provider}/${ref.model}`);
    }
    return model;
  }

  setMockResponses(responses: FauxResponseStep[]): void {
    if (this.mock === undefined) {
      this.enableMock(responses);
      return;
    }
    this.mock.setResponses(responses);
  }
}

function normalizeSelector(selector: ModelSelector): ModelRef {
  if (typeof selector === "string") {
    const separator = selector.indexOf("/");
    if (separator <= 0 || separator === selector.length - 1) {
      return {};
    }
    return {
      provider: selector.slice(0, separator),
      model: selector.slice(separator + 1),
    };
  }

  if (selector.provider !== undefined && selector.model?.includes("/") === true) {
    return {
      provider: selector.provider,
      model: selector.model.slice(selector.model.indexOf("/") + 1),
    };
  }
  return selector;
}

function selectorToString(selector: ModelSelector): string {
  if (typeof selector === "string") {
    return selector;
  }
  return [selector.provider, selector.model].filter(Boolean).join("/") || "default";
}

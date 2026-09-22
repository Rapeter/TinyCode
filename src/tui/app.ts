import {
  ProcessTerminal,
  Text,
  TuiMainScreen,
  type Terminal,
} from "@earendil-works/pi-tui";

import type { RuntimeTask, TinyCodeRuntime } from "../runtime/runtime.js";
import { RuntimeEventRenderer } from "./renderer.js";

export interface TinyCodeTuiOptions {
  terminal?: Terminal;
}

/** Thin UI shell: Runtime remains responsible for execution and product events. */
export class TinyCodeTui {
  private readonly screen: TuiMainScreen;
  private readonly transcript: Text;
  private readonly renderer = new RuntimeEventRenderer();
  private text = "";
  private started = false;

  constructor(options: TinyCodeTuiOptions = {}) {
    const terminal = options.terminal ?? new ProcessTerminal();
    this.screen = new TuiMainScreen(terminal);
    this.transcript = new Text("");
    this.screen.addChild(this.transcript);
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.screen.start();
  }

  stop(): void {
    if (!this.started) {
      return;
    }
    this.screen.stop();
    this.started = false;
  }

  handle(event: Parameters<RuntimeEventRenderer["render"]>[0]): void {
    this.text += this.renderer.render(event);
    this.transcript.setText(this.text);
    if (this.started) {
      this.screen.requestRender();
    }
  }

  async run(runtime: TinyCodeRuntime, task: RuntimeTask, signal?: AbortSignal): Promise<void> {
    this.start();
    try {
      for await (const event of runtime.run(task, signal)) {
        this.handle(event);
      }
    } finally {
      this.stop();
    }
  }
}

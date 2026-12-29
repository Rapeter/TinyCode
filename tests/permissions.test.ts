import { describe, expect, it } from "vitest";

import {
  classifyCommand,
  PermissionManager,
} from "../src/permissions/index.js";

describe("shell permission policy", () => {
  it("classifies read-only commands as safe", () => {
    expect(classifyCommand("git status").risk).toBe("safe");
    expect(classifyCommand("node --version").risk).toBe("safe");
  });

  it("classifies writes and destructive commands separately", () => {
    expect(classifyCommand("mkdir src").risk).toBe("write");
    expect(classifyCommand("rm -rf build").risk).toBe("destructive");
  });

  it("hard-denies catastrophic commands", () => {
    const result = classifyCommand("rm -rf /");
    expect(result.risk).toBe("destructive");
    expect(result.hardDeny).toBe(true);
  });

  it("classifies separator-chained and subshell commands without surrounding spaces", () => {
    expect(classifyCommand("git status;rm -rf build")).toMatchObject({
      risk: "destructive",
      hardDeny: false,
    });
    expect(classifyCommand("git status&&rm -rf build")).toMatchObject({
      risk: "destructive",
      hardDeny: false,
    });
    expect(classifyCommand("echo $(rm -rf build)")).toMatchObject({
      risk: "destructive",
      hardDeny: false,
    });
    expect(classifyCommand("git status;mkdir tmp")).toMatchObject({
      risk: "write",
      hardDeny: false,
    });
    expect(classifyCommand("echo normal")).toMatchObject({
      risk: "safe",
      hardDeny: false,
    });
  });

  it("hard-denies root wildcard, flag-reordered, and chained catastrophic deletes without over-blocking subpaths", () => {
    expect(classifyCommand("rm -rf /*")).toMatchObject({
      risk: "destructive",
      hardDeny: true,
    });
    expect(classifyCommand("rm -fr --no-preserve-root /")).toMatchObject({
      risk: "destructive",
      hardDeny: true,
    });
    expect(classifyCommand("echo ok && rm -rf /")).toMatchObject({
      risk: "destructive",
      hardDeny: true,
    });
    expect(classifyCommand("rm -rf /tmp/build")).toMatchObject({
      risk: "destructive",
      hardDeny: false,
    });
  });

  it("maps tool and shell policy into allow, ask, or deny", async () => {
    const manager = new PermissionManager();

    await expect(manager.check("read", { path: "README.md" })).resolves.toMatchObject({
      action: "allow",
    });
    await expect(manager.check("write", { path: "README.md" })).resolves.toMatchObject({
      action: "ask",
    });
    await expect(manager.check("bash", { command: "rm -rf /" })).resolves.toMatchObject({
      action: "deny",
    });
  });

  it("can resolve an ask through an approval callback", async () => {
    const asked: string[] = [];
    const manager = new PermissionManager({
      approval: (request) => {
        asked.push(request.toolName);
        return true;
      },
    });

    await expect(manager.check("write", { path: "README.md" })).resolves.toMatchObject({ action: "allow" });
    expect(asked).toEqual(["write"]);
  });
});

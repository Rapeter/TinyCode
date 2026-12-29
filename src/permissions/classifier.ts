export type ShellRisk = "safe" | "write" | "destructive";

export interface ShellClassification {
  risk: ShellRisk;
  hardDeny: boolean;
  reason: string;
}

export function classifyCommand(command: string): ShellClassification {
  const normalized = command.trim();
  if (isCatastrophic(normalized)) {
    return {
      risk: "destructive",
      hardDeny: true,
      reason: "The command targets a system-wide destructive operation",
    };
  }

  if (/(?:^|[\s;&|(`])(rm|rmdir|del|erase|format|mkfs|shutdown|reboot)(?:[\s;&|)]|$)/i.test(normalized)
    || /(?:^|[\s;&|(`])git\s+(?:clean\s+-[a-z]*f|reset\s+--hard)/i.test(normalized)) {
    return {
      risk: "destructive",
      hardDeny: false,
      reason: "The command can delete, reset, or destroy data",
    };
  }

  if (/[>|]|(?:^|[\s;&|(`])(mkdir|md|touch|cp|copy|mv|move|ren|rename|npm\s+(?:install|uninstall|update)|pnpm\s+(?:add|remove)|yarn\s+(?:add|remove))(?:[\s;&|)]|$)/i.test(normalized)) {
    return {
      risk: "write",
      hardDeny: false,
      reason: "The command can change files or dependencies",
    };
  }

  return {
    risk: "safe",
    hardDeny: false,
    reason: "The command matches the read-only default policy",
  };
}

function isCatastrophic(command: string): boolean {
  return /(?:^|[\s;&|(`])rm\s+(?:-[a-z]*r[a-z]*f[a-z]*|-[a-z]*f[a-z]*r[a-z]*|(?:-r|--recursive)\s+(?:-f|--force)|(?:-f|--force)\s+(?:-r|--recursive))(?:\s+--no-preserve-root)?\s+\/(?:\*|\s|$|[;&|)])/i.test(command)
    || /(?:^|[\s;&|(`])(?:del|rmdir)\s+.*(?:[A-Za-z]:\\|\\\\\?\\|\/)(?:\*|\s|$|[;&|)])/i.test(command)
    || /(?:^|[\s;&|(`])format\s+[A-Za-z]:/i.test(command)
    || /(?:^|[\s;&|(`])mkfs(?:\.|\s)/i.test(command);
}


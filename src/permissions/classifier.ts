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

  if (/(^|\s)(rm|rmdir|del|erase|format|mkfs|shutdown|reboot)(\s|$)/i.test(normalized)
    || /git\s+clean\s+-[a-z]*f|git\s+reset\s+--hard/i.test(normalized)) {
    return {
      risk: "destructive",
      hardDeny: false,
      reason: "The command can delete, reset, or destroy data",
    };
  }

  if (/[>|]|(^|\s)(mkdir|md|touch|cp|copy|mv|move|ren|rename|npm\s+(install|uninstall|update)|pnpm\s+(add|remove)|yarn\s+(add|remove))(\s|$)/i.test(normalized)) {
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
  return /rm\s+-[a-z]*r[a-z]*f[a-z]*\s+\/$/i.test(command)
    || /(?:del|rmdir)\s+.*(?:[A-Za-z]:\\|\\\\\?\\|\/)$/.test(command)
    || /format\s+[A-Za-z]:/i.test(command)
    || /mkfs(?:\.|\s)/i.test(command);
}


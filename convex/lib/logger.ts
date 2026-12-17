/**
 * Structured logger. Each call emits one JSON line:
 *   { "level", "event", "ts", ...fields }
 * Never log secrets, signatures, tokens, emails or full request bodies.
 */

export type LogLevel = "info" | "warn" | "error";

export type LogFields = Record<string, unknown>;

export interface Logger {
  info(event: string, fields?: LogFields): void;
  warn(event: string, fields?: LogFields): void;
  error(event: string, fields?: LogFields): void;
}

const SINKS: Record<LogLevel, (line: string) => void> = {
  info: (line) => console.log(line),
  warn: (line) => console.warn(line),
  error: (line) => console.error(line),
};

function emit(level: LogLevel, event: string, fields?: LogFields): void {
  const entry = { ...fields, level, event, ts: new Date().toISOString() };
  let line: string;
  try {
    line = JSON.stringify(entry);
  } catch {
    line = JSON.stringify({ level, event, ts: entry.ts, logError: "fields_not_serializable" });
  }
  SINKS[level](line);
}

export const log: Logger = {
  info: (event, fields) => emit("info", event, fields),
  warn: (event, fields) => emit("warn", event, fields),
  error: (event, fields) => emit("error", event, fields),
};

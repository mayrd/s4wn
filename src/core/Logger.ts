/**
 * S4WN Structured Logging Framework
 * Provides consistent logging across the application with severity levels.
 */

export enum LogLevel {
  DEBUG = 0,
  INFO = 1,
  WARN = 2,
  ERROR = 3,
  FATAL = 4,
}

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  levelName: string;
  category: string;
  message: string;
  context?: unknown;
}

function sanitizeLogContext(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;
  if (t === 'bigint') return String(value);
  if (t === 'function') return `[Function ${(value as { name?: string }).name || 'anonymous'}]`;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }
  if (t !== 'object') return String(value);
  if (depth >= 4) return '[MaxDepth]';
  const obj = value as object;
  if (seen.has(obj)) return '[Circular]';
  seen.add(obj);
  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeLogContext(item, depth + 1, seen));
  }
  const out: Record<string, unknown> = {};
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 40);
  for (const [k, v] of entries) {
    if (k === 'promise') continue;
    out[k] = sanitizeLogContext(v, depth + 1, seen);
  }
  return out;
}

class Logger {
  private static instance: Logger;
  private static readonly MAX_HISTORY = 200;
  private currentLevel: LogLevel = LogLevel.INFO;
  private history: LogEntry[] = [];

  private constructor() {}

  public static getInstance(): Logger {
    if (!Logger.instance) {
      Logger.instance = new Logger();
    }
    return Logger.instance;
  }

  public setLevel(level: LogLevel): void {
    this.currentLevel = level;
    console.log(`[Logger] Log level set to ${LogLevel[level]}`);
  }

  public getRecentLogs(limit = Logger.MAX_HISTORY): LogEntry[] {
    if (limit <= 0) return [];
    const start = Math.max(0, this.history.length - limit);
    return this.history.slice(start).map((entry) => ({ ...entry }));
  }

  public clearHistory(): void {
    this.history = [];
  }

  private log(level: LogLevel, category: string, message: string, context?: any): void {
    const shouldPrint = level >= this.currentLevel;
    const shouldRecord = shouldPrint || level >= LogLevel.WARN;
    if (!shouldRecord) return;

    const levelName = LogLevel[level];
    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      levelName,
      category,
      message,
      ...(context !== undefined ? { context: sanitizeLogContext(context) } : {}),
    };

    this.history.push(entry);
    if (this.history.length > Logger.MAX_HISTORY) {
      this.history.splice(0, this.history.length - Logger.MAX_HISTORY);
    }

    if (!shouldPrint) return;

    const formattedMessage = `[${entry.timestamp}] [${levelName}] [${category}] ${message}`;

    switch (level) {
      case LogLevel.DEBUG:
        console.debug(formattedMessage, context || '');
        break;
      case LogLevel.INFO:
        console.info(formattedMessage, context || '');
        break;
      case LogLevel.WARN:
        console.warn(formattedMessage, context || '');
        break;
      case LogLevel.ERROR:
      case LogLevel.FATAL:
        console.error(formattedMessage, context || '');
        break;
    }
  }

  public debug(category: string, message: string, context?: any): void {
    this.log(LogLevel.DEBUG, category, message, context);
  }

  public info(category: string, message: string, context?: any): void {
    this.log(LogLevel.INFO, category, message, context);
  }

  public warn(category: string, message: string, context?: any): void {
    this.log(LogLevel.WARN, category, message, context);
  }

  public error(category: string, message: string, context?: any): void {
    this.log(LogLevel.ERROR, category, message, context);
  }

  public fatal(category: string, message: string, context?: any): void {
    this.log(LogLevel.FATAL, category, message, context);
  }
}

export const logger = Logger.getInstance();
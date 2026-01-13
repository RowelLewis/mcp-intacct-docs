type LogLevel = 'error' | 'warn' | 'info' | 'debug';

const levelPriority: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

function parseLevel(value: string | undefined): LogLevel {
  if (!value) return 'info';
  const lower = value.toLowerCase();
  if (['error', 'warn', 'info', 'debug'].includes(lower)) return lower as LogLevel;
  return 'info';
}

export class Logger {
  private minLevel: LogLevel;

  constructor(levelEnv?: string) {
    this.minLevel = parseLevel(levelEnv);
  }

  error(message: string, meta?: Record<string, unknown>): void {
    this.log('error', message, meta);
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.log('warn', message, meta);
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.log('info', message, meta);
  }

  debug(message: string, meta?: Record<string, unknown>): void {
    this.log('debug', message, meta);
  }

  private log(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
    if (levelPriority[level] > levelPriority[this.minLevel]) {
      return;
    }

    const payload = {
      level,
      message,
      timestamp: new Date().toISOString(),
      ...(meta || {}),
    };

    if (level === 'error' || level === 'warn') {
      console.error(JSON.stringify(payload));
    } else {
      console.log(JSON.stringify(payload));
    }
  }
}
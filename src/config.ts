import path from 'path';
import { clampLimit } from './core/limits.js';

export type TransportKind = 'stdio' | 'http';

export interface AppConfig {
  specDir: string;
  maxResponseChars: number;
  transport: TransportKind;
  httpPort: number;
  logLevel?: string;
}

export function loadConfig(baseDir: string): AppConfig {
  const transportEnv = (process.env.TRANSPORT || 'stdio').toLowerCase();
  const transport: TransportKind = transportEnv === 'http' ? 'http' : 'stdio';

  const maxResponseChars = clampLimit(process.env.MAX_RESPONSE_CHARS, 12000);
  const httpPort = clampLimit(process.env.HTTP_PORT, 3000);

  const specDir = process.env.SPEC_DIR || path.join(baseDir, '..', 'data', 'sage-intacct-rest-api');

  return {
    specDir,
    maxResponseChars,
    transport,
    httpPort,
    logLevel: process.env.LOG_LEVEL,
  };
}

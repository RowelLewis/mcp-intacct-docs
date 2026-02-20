import path from 'path';
import { clampLimit } from './core/limits.js';

export type TransportKind = 'stdio' | 'http';

export interface AppConfig {
  specDir: string;
  maxResponseChars: number;
  transport: TransportKind;
  httpPort: number;
  httpHost: string;
  logLevel?: string;
  cacheTtlMs: number;
  cacheMaxSize: number;
  maxBodyBytes: number;
  rateLimitRpm: number;
}

export function loadConfig(baseDir: string): AppConfig {
  const transportEnv = (process.env.TRANSPORT || 'stdio').toLowerCase();
  const transport: TransportKind = transportEnv === 'http' ? 'http' : 'stdio';

  const maxResponseChars = clampLimit(process.env.MAX_RESPONSE_CHARS, 12000);
  const httpPort = clampLimit(process.env.HTTP_PORT, 3000);
  const cacheTtlMs = Math.min(clampLimit(process.env.CACHE_TTL_MS, 300_000), 3_600_000);
  const cacheMaxSize = Math.min(clampLimit(process.env.CACHE_MAX_SIZE, 100), 10_000);
  const maxBodyBytes = clampLimit(process.env.MAX_BODY_BYTES, 1_048_576);
  const rateLimitRpm = clampLimit(process.env.RATE_LIMIT_RPM, 60);
  const httpHost = process.env.HTTP_HOST || '127.0.0.1';

  const specDir = process.env.SPEC_DIR || path.join(baseDir, '..', 'data', 'sage-intacct-rest-api');

  return {
    specDir,
    maxResponseChars,
    transport,
    httpPort,
    httpHost,
    logLevel: process.env.LOG_LEVEL,
    cacheTtlMs,
    cacheMaxSize,
    maxBodyBytes,
    rateLimitRpm,
  };
}

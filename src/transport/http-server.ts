import http, { IncomingMessage, ServerResponse } from 'http';
import { Logger } from '../core/logging.js';
import { LRUCache } from '../core/cache.js';
import { Metrics } from '../core/metrics.js';

type ToolResult = { content: Array<{ type: string; text: string }>; isError?: boolean };

interface StartHttpServerOptions {
  port: number;
  host?: string;
  logger: Logger;
  getTools: () => unknown[];
  handleToolRequest: (name: string, args: Record<string, unknown>) => Promise<ToolResult>;
  cacheTtlMs?: number;
  cacheMaxSize?: number;
  maxBodyBytes?: number;
  rateLimitRpm?: number;
  metrics?: Metrics;
}

const MAX_BODY_BYTES_DEFAULT = 1_048_576; // 1 MB
const RATE_LIMIT_RPM_DEFAULT = 60;

/**
 * Simple per-IP sliding-window rate limiter.
 */
class RateLimiter {
  private windows = new Map<string, number[]>();
  private readonly maxRequests: number;
  private readonly windowMs = 60_000;

  constructor(maxRequests: number) {
    this.maxRequests = maxRequests;
  }

  allow(ip: string): boolean {
    const now = Date.now();
    const cutoff = now - this.windowMs;
    let timestamps = this.windows.get(ip);
    if (!timestamps) {
      timestamps = [];
      this.windows.set(ip, timestamps);
    }
    // Prune expired entries
    while (timestamps.length > 0 && timestamps[0] < cutoff) {
      timestamps.shift();
    }
    if (timestamps.length >= this.maxRequests) {
      return false;
    }
    timestamps.push(now);
    // Periodic cleanup of stale IPs (every 100th new IP)
    if (this.windows.size > 10_000) {
      for (const [key, ts] of this.windows) {
        if (ts.length === 0 || ts[ts.length - 1] < cutoff) {
          this.windows.delete(key);
        }
      }
    }
    return true;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.end(payload);
}

async function parseJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > maxBytes) {
        rejected = true;
        req.resume(); // drain remaining data
        reject(new BodyTooLargeError(`Request body exceeds ${maxBytes} bytes`));
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve(undefined);
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', (err) => reject(err));
  });
}

class BodyTooLargeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BodyTooLargeError';
  }
}

export async function startHttpServer(options: StartHttpServerOptions): Promise<http.Server> {
  const {
    port,
    host = '127.0.0.1',
    logger,
    getTools,
    handleToolRequest,
    cacheTtlMs = 300_000,
    cacheMaxSize = 100,
    maxBodyBytes = MAX_BODY_BYTES_DEFAULT,
    rateLimitRpm = RATE_LIMIT_RPM_DEFAULT,
    metrics,
  } = options;

  const cache = new LRUCache<ToolResult>(cacheMaxSize, cacheTtlMs);
  const rateLimiter = new RateLimiter(rateLimitRpm);

  const server = http.createServer(async (req, res) => {
    const start = Date.now();
    try {
      const clientIp = req.socket.remoteAddress ?? 'unknown';
      if (!rateLimiter.allow(clientIp)) {
        return sendJson(res, 429, { error: 'Too many requests' });
      }

      const method = req.method || 'GET';
      const url = req.url || '/';

      if (method === 'GET' && url === '/tools') {
        return sendJson(res, 200, { tools: getTools() });
      }

      if (method === 'GET' && url === '/health') {
        const response = await handleToolRequest('health', {});
        return sendJson(res, response.isError ? 500 : 200, response);
      }

      if (method === 'POST' && url === '/call') {
        let body: unknown;
        try {
          body = await parseJsonBody(req, maxBodyBytes);
        } catch (parseErr) {
          if (parseErr instanceof BodyTooLargeError) {
            return sendJson(res, 413, { error: 'Request body too large' });
          }
          return sendJson(res, 400, { error: 'Invalid JSON body' });
        }

        const { name, arguments: args } = (body as { name?: string; arguments?: Record<string, unknown> }) || {};

        if (!name || typeof name !== 'string') {
          return sendJson(res, 400, { error: "Field 'name' is required and must be a string" });
        }
        const safeArgs = (args && typeof args === 'object') ? (args as Record<string, unknown>) : {};

        // Check cache (skip for health tool — it has live stats)
        const cacheKey = name !== 'health' ? JSON.stringify({ name, args: safeArgs }) : null;
        if (cacheKey) {
          const cached = cache.get(cacheKey);
          if (cached) {
            metrics?.recordCacheHit();
            return sendJson(res, 200, cached);
          }
          metrics?.recordCacheMiss();
        }

        const response = await handleToolRequest(name, safeArgs);

        // Cache only successful responses
        if (cacheKey && !response.isError) {
          cache.set(cacheKey, response);
        }

        const status = response.isError
          ? (name === 'health' ? 500 : 503)
          : 200;
        return sendJson(res, status, response);
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      logger.error('HTTP handler error', { error: err instanceof Error ? err.message : String(err) });
      sendJson(res, 500, { error: 'Internal Server Error' });
    } finally {
      const duration = Date.now() - start;
      logger.debug('HTTP request complete', {
        method: req.method,
        url: req.url,
        status: res.statusCode,
        durationMs: duration,
      });
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(port, host, () => resolve());
  });

  return server;
}

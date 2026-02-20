import http, { IncomingMessage, ServerResponse } from 'http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Logger } from '../core/logging.js';

type HealthResult = { content: Array<{ type: string; text: string }>; isError?: boolean };

interface StartHttpServerOptions {
  port: number;
  host?: string;
  logger: Logger;
  /** Factory called once per HTTP request to create a fresh McpServer (stateless mode). */
  createMcpServer: () => McpServer;
  /** Handler for the non-MCP GET /health endpoint used by ops/readiness probes. */
  handleHealthRequest: () => Promise<HealthResult>;
  maxBodyBytes?: number;
  rateLimitRpm?: number;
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
    // Periodic cleanup of stale IPs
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
    createMcpServer,
    handleHealthRequest,
    maxBodyBytes = MAX_BODY_BYTES_DEFAULT,
    rateLimitRpm = RATE_LIMIT_RPM_DEFAULT,
  } = options;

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

      // Non-MCP health endpoint for ops/readiness probes
      if (method === 'GET' && url === '/health') {
        const response = await handleHealthRequest();
        return sendJson(res, response.isError ? 500 : 200, response);
      }

      // Pre-parse POST body to enforce size limits before passing to MCP transport
      let parsedBody: unknown;
      if (method === 'POST') {
        try {
          parsedBody = await parseJsonBody(req, maxBodyBytes);
        } catch (err) {
          if (err instanceof BodyTooLargeError) {
            return sendJson(res, 413, { error: 'Request body too large' });
          }
          return sendJson(res, 400, { error: 'Invalid JSON body' });
        }
      }

      // MCP Streamable HTTP transport — stateless, one server instance per request
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // stateless: no session tracking
        enableJsonResponse: true,       // plain JSON responses instead of SSE
      });
      const mcpServer = createMcpServer();
      await mcpServer.connect(transport);
      await transport.handleRequest(req, res, parsedBody);
    } catch (err) {
      logger.error('HTTP handler error', { error: err instanceof Error ? err.message : String(err) });
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal Server Error' });
      }
    } finally {
      logger.debug('HTTP request complete', {
        method: req.method,
        url: req.url,
        status: res.statusCode,
        durationMs: Date.now() - start,
      });
    }
  });

  await new Promise<void>((resolve) => {
    server.listen(port, host, () => resolve());
  });

  return server;
}

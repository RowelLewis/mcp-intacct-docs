import http, { IncomingMessage, ServerResponse } from 'http';
import { Logger } from '../core/logging.js';

interface StartHttpServerOptions {
  port: number;
  logger: Logger;
  getTools: () => unknown[];
  handleToolRequest: (name: string, args: Record<string, unknown>) => Promise<{ content: Array<{ type: string; text: string }>; isError?: boolean }>;
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.end(payload);
}

async function parseJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk) => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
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

export async function startHttpServer(options: StartHttpServerOptions): Promise<http.Server> {
  const { port, logger, getTools, handleToolRequest } = options;

  const server = http.createServer(async (req, res) => {
    const start = Date.now();
    try {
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
          body = await parseJsonBody(req);
        } catch (err) {
          return sendJson(res, 400, { error: 'Invalid JSON body' });
        }

        const { name, arguments: args } = (body as { name?: string; arguments?: Record<string, unknown> }) || {};

        if (!name || typeof name !== 'string') {
          return sendJson(res, 400, { error: "Field 'name' is required and must be a string" });
        }
        const safeArgs = (args && typeof args === 'object') ? (args as Record<string, unknown>) : {};

        const response = await handleToolRequest(name, safeArgs);
        const status = response.isError ? (name === 'health' ? 500 : 503) : 200;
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
    server.listen(port, () => resolve());
  });

  return server;
}

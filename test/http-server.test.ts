import { describe, test } from 'vitest';
import assert from 'node:assert';
import { once } from 'node:events';
import http from 'node:http';
import { z } from 'zod';
import { startHttpServer } from '../src/transport/http-server.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

function requestJSON(options: http.RequestOptions, body?: unknown): Promise<{ status: number; headers: http.IncomingHttpHeaders; json: any }> {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const headers: Record<string, string | number> = { ...(options.headers as Record<string, string> || {}) };
    if (payload) headers['Content-Length'] = Buffer.byteLength(payload);
    const req = http.request({ ...options, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        try {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, json: text ? JSON.parse(text) : {} });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function mcpPost(port: number, body: unknown): Promise<{ status: number; headers: http.IncomingHttpHeaders; json: any }> {
  return requestJSON(
    {
      hostname: '127.0.0.1',
      port,
      path: '/',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
      },
    },
    body
  );
}

function sendRawBody(port: number, body: Buffer): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: '/',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'Content-Length': body.length,
      },
    }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        try {
          resolve({ status: res.statusCode ?? 0, json: text ? JSON.parse(text) : {} });
        } catch (err) {
          reject(err);
        }
      });
    });
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

interface WithServerOptions {
  initializing?: boolean;
  maxBodyBytes?: number;
  rateLimitRpm?: number;
}

class NoopLogger {
  info() {}
  debug() {}
  warn() {}
  error() {}
}

function createTestMcpServerFactory(initializing = false): () => McpServer {
  return () => {
    const server = new McpServer({ name: 'test', version: '0.0.1' });
    server.tool('health', 'health', async () => {
      return { content: [{ type: 'text' as const, text: 'ok' }] };
    });
    server.tool('search-endpoints', 'search', { query: z.string() }, async ({ query }) => {
      if (initializing) {
        return { content: [{ type: 'text' as const, text: 'init' }], isError: true as const };
      }
      return { content: [{ type: 'text' as const, text: `query:${query}` }] };
    });
    return server;
  };
}

async function withServer(opts: WithServerOptions, fn: (port: number) => Promise<void>) {
  const { initializing = false, maxBodyBytes, rateLimitRpm } = opts;

  const placeholder = http.createServer();
  placeholder.listen(0);
  await once(placeholder, 'listening');
  const addr = placeholder.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  placeholder.close();

  const running = await startHttpServer({
    port,
    logger: new NoopLogger() as any,
    createMcpServer: createTestMcpServerFactory(initializing),
    handleHealthRequest: () => ({ content: [{ type: 'text' as const, text: 'ok' }] }),
    ...(maxBodyBytes !== undefined && { maxBodyBytes }),
    ...(rateLimitRpm !== undefined && { rateLimitRpm }),
  });

  try {
    await fn(port);
  } finally {
    await new Promise<void>((resolve) => running.close(() => resolve()));
  }
}

describe('MCP HTTP transport', () => {
  test('tools/list returns tool array', async () => {
    await withServer({}, async (port) => {
      const res = await mcpPost(port, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
      assert.strictEqual(res.status, 200);
      assert.ok(Array.isArray(res.json.result?.tools));
      assert.ok(res.json.result.tools.find((t: any) => t.name === 'health'));
    });
  });

  test('tools/call happy path returns result', async () => {
    await withServer({}, async (port) => {
      const res = await mcpPost(port, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search-endpoints', arguments: { query: 'acct' } },
      });
      assert.strictEqual(res.status, 200);
      assert.ok(res.json.result?.content[0].text.includes('acct'));
    });
  });

  test('tools/call while initializing returns isError: true (HTTP 200)', async () => {
    await withServer({ initializing: true }, async (port) => {
      const res = await mcpPost(port, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'search-endpoints', arguments: { query: 'acct' } },
      });
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.result?.isError, true);
    });
  });

  test('GET /health returns 200', async () => {
    await withServer({}, async (port) => {
      const res = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
      assert.strictEqual(res.status, 200);
      assert.ok(res.json.content[0].text.includes('ok'));
    });
  });

  test('body too large returns 413', async () => {
    await withServer({ maxBodyBytes: 64 }, async (port) => {
      const res = await sendRawBody(port, Buffer.alloc(128, 'x'));
      assert.strictEqual(res.status, 413);
      assert.ok(res.json.error.includes('too large'));
    });
  });

  test('rate limiting returns 429 after limit exceeded', async () => {
    await withServer({ rateLimitRpm: 2 }, async (port) => {
      const r1 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
      assert.strictEqual(r1.status, 200);
      const r2 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
      assert.strictEqual(r2.status, 200);
      const r3 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
      assert.strictEqual(r3.status, 429);
      assert.ok(r3.json.error.includes('Too many'));
    });
  });

  test('missing Accept header returns 406', async () => {
    await withServer({}, async (port) => {
      const res = await requestJSON(
        {
          hostname: '127.0.0.1',
          port,
          path: '/',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        },
        { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
      );
      assert.strictEqual(res.status, 406);
    });
  });

  test('wrong Content-Type returns 415', async () => {
    await withServer({}, async (port) => {
      const res = await requestJSON(
        {
          hostname: '127.0.0.1',
          port,
          path: '/',
          method: 'POST',
          headers: { 'Content-Type': 'text/plain', 'Accept': 'application/json, text/event-stream' },
        },
        { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
      );
      assert.strictEqual(res.status, 415);
    });
  });
});

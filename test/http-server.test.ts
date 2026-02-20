import assert from 'node:assert';
import { once } from 'node:events';
import http from 'node:http';
import { z } from 'zod';
import { startHttpServer } from '../src/transport/http-server.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

// JSON request helper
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

// MCP Streamable HTTP POST helper — sends a proper JSON-RPC request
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

function createTestHandle(initializing = false) {
  return async (name: string, args: Record<string, unknown>) => {
    if (initializing && name !== 'health') {
      return { content: [{ type: 'text' as const, text: 'init' }], isError: true as const };
    }
    if (name === 'health') return { content: [{ type: 'text' as const, text: 'ok' }] };
    if (name === 'search-endpoints') return { content: [{ type: 'text' as const, text: `query:${args.query}` }] };
    return { content: [{ type: 'text' as const, text: 'unknown' }], isError: true as const };
  };
}

/** Returns a factory that creates McpServer instances wired to fake handlers. */
function createTestMcpServerFactory(initializing = false): () => McpServer {
  return () => {
    const server = new McpServer({ name: 'test', version: '0.0.1' });
    server.tool('health', 'health', async () => createTestHandle(initializing)('health', {}));
    server.tool('search-endpoints', 'search', { query: z.string() }, async ({ query }) =>
      createTestHandle(initializing)('search-endpoints', { query })
    );
    return server;
  };
}

class NoopLogger {
  info() {}
  debug() {}
  warn() {}
  error() {}
}

interface WithServerOptions {
  initializing?: boolean;
  maxBodyBytes?: number;
  rateLimitRpm?: number;
}

async function withServer(initializingOrOpts: boolean | WithServerOptions, fn: (port: number) => Promise<void>) {
  const opts: WithServerOptions = typeof initializingOrOpts === 'boolean'
    ? { initializing: initializingOrOpts }
    : initializingOrOpts;
  const { initializing = false, maxBodyBytes, rateLimitRpm } = opts;

  // Grab a free port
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
    handleHealthRequest: () => createTestHandle(initializing)('health', {}),
    ...(maxBodyBytes !== undefined && { maxBodyBytes }),
    ...(rateLimitRpm !== undefined && { rateLimitRpm }),
  });

  try {
    await fn(port);
  } finally {
    await new Promise<void>((resolve) => running.close(() => resolve()));
  }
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

async function run() {
  // tools/list via MCP JSON-RPC
  await withServer(false, async (port) => {
    const res = await mcpPost(port, { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.json.result?.tools), 'result.tools should be an array');
    assert.ok(res.json.result.tools.find((t: any) => t.name === 'health'), 'health tool should be listed');
  });

  // tools/call happy path
  await withServer(false, async (port) => {
    const res = await mcpPost(port, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'search-endpoints', arguments: { query: 'acct' } },
    });
    assert.strictEqual(res.status, 200);
    assert.ok(res.json.result?.content[0].text.includes('acct'), 'result should contain query');
  });

  // tools/call when initializing — returns isError: true in result (not an HTTP error)
  await withServer(true, async (port) => {
    const res = await mcpPost(port, {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'search-endpoints', arguments: { query: 'acct' } },
    });
    assert.strictEqual(res.status, 200, 'JSON-RPC tool errors are HTTP 200');
    assert.strictEqual(res.json.result?.isError, true, 'result.isError should be true');
  });

  // GET /health (non-MCP endpoint for ops probes)
  await withServer(false, async (port) => {
    const res = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
    assert.strictEqual(res.status, 200);
    assert.ok(res.json.content[0].text.includes('ok'));
  });

  // 413 body too large (enforced before transport)
  await withServer({ maxBodyBytes: 64 }, async (port) => {
    const largeBody = Buffer.alloc(128, 'x');
    const res = await sendRawBody(port, largeBody);
    assert.strictEqual(res.status, 413);
    assert.ok(res.json.error.includes('too large'));
  });

  // 429 rate limiting
  await withServer({ rateLimitRpm: 2 }, async (port) => {
    const r1 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
    assert.strictEqual(r1.status, 200);
    const r2 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
    assert.strictEqual(r2.status, 200);
    // Third should be rate limited
    const r3 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
    assert.strictEqual(r3.status, 429);
    assert.ok(r3.json.error.includes('Too many'));
  });

  // 406 — missing Accept header (enforced by MCP transport)
  await withServer(false, async (port) => {
    const res = await requestJSON(
      {
        hostname: '127.0.0.1',
        port,
        path: '/',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }, // no Accept header
      },
      { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }
    );
    assert.strictEqual(res.status, 406);
  });

  // 415 — wrong Content-Type (enforced by MCP transport)
  await withServer(false, async (port) => {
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

  console.log('http-server tests passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

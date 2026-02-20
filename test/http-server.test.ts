import assert from 'node:assert';
import { once } from 'node:events';
import http from 'node:http';
import { startHttpServer } from '../src/transport/http-server.js';

// Simple supertest-lite helper using Node http.request
function requestJSON(options: http.RequestOptions, body?: unknown): Promise<{ status: number; json: any }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ ...options, headers: { 'Content-Type': 'application/json', ...(options.headers || {}) } }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        try {
          const json = text ? JSON.parse(text) : {};
          resolve({ status: res.statusCode ?? 0, json });
        } catch (err) {
          reject(err);
        }
      });
    });

    req.on('error', reject);
    if (body !== undefined) {
      req.write(JSON.stringify(body));
    }
    req.end();
  });
}

// Minimal fakes for tests
const fakeTools = [
  { name: 'health', description: 'health', inputSchema: { type: 'object', properties: {} } },
  { name: 'search-endpoints', description: 'search', inputSchema: { type: 'object', properties: {} } },
];

function createTestHandle(initializing = false) {
  return async (name: string, args: Record<string, unknown>) => {
    if (initializing && name !== 'health') {
      return { content: [{ type: 'text', text: 'init' }], isError: true };
    }
    if (name === 'health') return { content: [{ type: 'text', text: 'ok' }] };
    if (name === 'search-endpoints') return { content: [{ type: 'text', text: `query:${args.query}` }] };
    return { content: [{ type: 'text', text: 'unknown' }], isError: true };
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

  const logger = new NoopLogger();
  const server = http.createServer(); // placeholder to get a port
  server.listen(0);
  await once(server, 'listening');
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  server.close();

  const running = await startHttpServer({
    port,
    logger: logger as any,
    getTools: () => fakeTools,
    handleToolRequest: createTestHandle(initializing),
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
      path: '/call',
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': body.length },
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
  // /tools returns tool list
  await withServer(false, async (port) => {
    const res = await requestJSON({ hostname: '127.0.0.1', port, path: '/tools', method: 'GET' });
    assert.strictEqual(res.status, 200);
    assert.ok(Array.isArray(res.json.tools));
    assert.ok(res.json.tools.find((t: any) => t.name === 'health'));
  });

  // /call happy path
  await withServer(false, async (port) => {
    const res = await requestJSON(
      { hostname: '127.0.0.1', port, path: '/call', method: 'POST' },
      { name: 'search-endpoints', arguments: { query: 'acct' } }
    );
    assert.strictEqual(res.status, 200);
    assert.ok(res.json.content[0].text.includes('acct'));
  });

  // /call initializing returns 503
  await withServer(true, async (port) => {
    const res = await requestJSON(
      { hostname: '127.0.0.1', port, path: '/call', method: 'POST' },
      { name: 'search-endpoints', arguments: { query: 'acct' } }
    );
    assert.strictEqual(res.status, 503);
  });

  // /call validation error
  await withServer(false, async (port) => {
    const res = await requestJSON(
      { hostname: '127.0.0.1', port, path: '/call', method: 'POST' },
      { arguments: { query: 'acct' } }
    );
    assert.strictEqual(res.status, 400);
  });

  // /health
  await withServer(false, async (port) => {
    const res = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
    assert.strictEqual(res.status, 200);
    assert.ok(res.json.content[0].text.includes('ok'));
  });

  // 413 body too large
  await withServer({ maxBodyBytes: 64 }, async (port) => {
    const largeBody = Buffer.alloc(128, 'x');
    const res = await sendRawBody(port, largeBody);
    assert.strictEqual(res.status, 413);
    assert.ok(res.json.error.includes('too large'));
  });

  // 429 rate limiting
  await withServer({ rateLimitRpm: 2 }, async (port) => {
    // First two should succeed
    const r1 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
    assert.strictEqual(r1.status, 200);
    const r2 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
    assert.strictEqual(r2.status, 200);
    // Third should be rate limited
    const r3 = await requestJSON({ hostname: '127.0.0.1', port, path: '/health', method: 'GET' });
    assert.strictEqual(r3.status, 429);
    assert.ok(r3.json.error.includes('Too many'));
  });

  console.log('http-server tests passed');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
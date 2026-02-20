#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { fileURLToPath } from 'url';
import path from 'path';
import { startHttpServer } from './transport/http-server.js';
import { startStdioServer } from './transport/stdio.js';
import { Logger } from './core/logging.js';
import { loadConfig } from './config.js';
import { createApp } from './app.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Main MCP Server
 *
 * Uncle Bob's Clean Architecture in action:
 * - Entities: OpenAPI specs (external)
 * - Use Cases: Tool handlers (business logic in app.ts)
 * - Interface Adapters: SpecLoader, APIIndexer, ResponseFormatter
 * - Frameworks: MCP SDK (McpServer, transports)
 *
 * Dependencies point inward. Core business logic has no knowledge of MCP.
 */

const config = loadConfig(__dirname);
const logger = new Logger(config.logLevel);
const app = createApp(config, logger);

/**
 * Factory that creates a configured McpServer with all tools registered.
 * Called once for stdio, or once per HTTP request in stateless HTTP mode.
 */
function createMcpServer(): McpServer {
  const server = new McpServer({
    name: 'intacct-doc-server',
    version: '1.0.0',
  });
  app.registerTools(server);
  return server;
}

async function main() {
  await app.initialize();

  if (config.transport === 'http') {
    await startHttpServer({
      port: config.httpPort,
      host: config.httpHost,
      logger,
      createMcpServer,
      handleHealthRequest: () => Promise.resolve(app.getHealthResult()),
      maxBodyBytes: config.maxBodyBytes,
      rateLimitRpm: config.rateLimitRpm,
    });
    logger.info('Sage Intacct Documentation MCP Server running over HTTP', { host: config.httpHost, port: config.httpPort });
  } else {
    await startStdioServer(createMcpServer(), logger);
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[Server] Fatal error: ${message}`);
  process.exit(1);
});

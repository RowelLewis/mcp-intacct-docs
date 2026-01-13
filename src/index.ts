#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { fileURLToPath } from 'url';
import path from 'path';
import { startHttpServer } from './transport/http-server.js';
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
 * - Use Cases: Tool handlers (business logic)
 * - Interface Adapters: SpecLoader, APIIndexer, ResponseFormatter
 * - Frameworks: MCP SDK
 * 
 * Dependencies point inward. Core business logic has no knowledge of MCP.
 */

const config = loadConfig(__dirname);
const logger = new Logger(config.logLevel);
const app = createApp(config, logger);

/**
 * Create and configure MCP server.
 */
const server = new Server(
  {
    name: 'intacct-doc-server',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: app.getTools(),
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  return app.handleToolRequest(request.params.name, request.params.arguments as Record<string, unknown>);
});

async function main() {
  await app.initialize();
  
  if (config.transport === 'http') {
    await startHttpServer({
      port: config.httpPort,
      logger,
      getTools: app.getTools,
      handleToolRequest: app.handleToolRequest,
    });
    logger.info('Sage Intacct Documentation MCP Server running over HTTP', { port: config.httpPort });
  } else {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    logger.info('Sage Intacct Documentation MCP Server running over stdio');
  }
}

main().catch((error) => {
  console.error('[Server] Fatal error:', error);
  process.exit(1);
});

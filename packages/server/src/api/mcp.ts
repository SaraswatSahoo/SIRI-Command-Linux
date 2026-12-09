import { Router, type Request, type Response } from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { ToolRegistry } from '../tools/registry.js';
import type { ClaudeCodeAgent } from '../agent/claude-code.js';
import { extractKey, keyMatches } from './auth.js';
import { createLogger } from '../logger.js';

const log = createLogger('mcp');

/**
 * JARVIS's tools as an MCP server, for the Claude Code backend. Each Claude Code run gets
 * its own unguessable URL token, valid only while that run is active, and must also send
 * the SIRI_API_KEY. Stateless: every POST is a complete JSON-RPC exchange.
 */
export function mcpRouter(registry: ToolRegistry, agent: ClaudeCodeAgent, apiKey: string): Router {
  const r = Router();
  const tools = registry.anthropicTools().map((t) => ({ name: t.name, description: t.description ?? '', inputSchema: t.input_schema }));

  r.post('/mcp/:token', async (req: Request, res: Response) => {
    const token = String(req.params.token);
    if (!keyMatches(extractKey(req), apiKey) || !agent.isActiveToken(token)) {
      res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Unauthorized' }, id: null });
      return;
    }
    const server = new Server({ name: 'jarvis', version: '2.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const { name, arguments: args } = request.params;
      const out = await agent.callTool(token, name, args ?? {});
      return {
        content: [
          { type: 'text' as const, text: out.text },
          ...(out.images ?? []).map((img) => ({ type: 'image' as const, data: img.base64, mimeType: img.mediaType })),
        ],
        isError: out.isError,
      };
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      log.error({ err }, 'MCP request failed');
      if (!res.headersSent) res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null });
    }
  });

  // Stateless server: no SSE stream or session teardown.
  r.all('/mcp/:token', (_req, res) => {
    res.status(405).set('Allow', 'POST').json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });
  });
  return r;
}

// mcp-manager.js
// Uses dynamic import() because MCP SDK is ESM-only

let Client, StdioClientTransport;
const connections = {};

// Load the MCP SDK (only once)
async function loadSDK() {
  if (!Client) {
    const clientMod = await import(
      '@modelcontextprotocol/sdk/client/index.js'
    );
    const stdioMod = await import(
      '@modelcontextprotocol/sdk/client/stdio.js'
    );
    Client = clientMod.Client;
    StdioClientTransport = stdioMod.StdioClientTransport;
  }
}

// ==========================================
// Connect to an MCP server
// ==========================================
async function connectServer(name, command, args, env) {
  console.log(`  Connecting to MCP server: ${name}...`);

  try {
    await loadSDK();

    const transport = new StdioClientTransport({
      command: command,
      args: args || [],
      env: { ...process.env, ...(env || {}) }
    });

    const client = new Client({
      name: 'mcp-command-center',
      version: '1.0.0'
    });

    await client.connect(transport);

    const toolsList = await client.listTools();
    const tools = toolsList.tools || [];

    console.log(`  ✅ Connected! ${tools.length} tools:`);
    tools.forEach(t =>
      console.log(`     - ${t.name}`));

    connections[name] = { client, tools };
    return tools;

  } catch (error) {
    console.error(`  ❌ Failed: ${name}:`,
      error.message);
    return [];
  }
}

// ==========================================
// Call a tool on a connected server
// ==========================================
async function callTool(serverName, toolName, args) {
  const conn = connections[serverName];
  if (!conn) {
    throw new Error(`Server ${serverName} not connected`);
  }

  console.log(`  Calling ${serverName}/${toolName}...`);

  const result = await conn.client.callTool({
    name: toolName,
    arguments: args || {}
  });

  if (result.content && result.content.length > 0) {
    return result.content
      .map(c => c.text || '')
      .join('\n');
  }
  return JSON.stringify(result);
}

// ==========================================
// Gather context from GitHub
// ==========================================
async function gatherContext(query) {
  const contextParts = [];

  if (connections['github']) {
    try {
      console.log('  Searching GitHub for context...');
      // Extract key terms for better GitHub search
      // Try searching with a simplified query
      const searchTerms = query
        .replace(/evaluate|analyze|assess|recommend|the|and|for|on|in|its|this|which|ones|are|top|implementations/gi, '')
        .trim()
        .split(/\s+/)
        .filter(w => w.length > 2)
        .slice(0, 3)
        .join(' ');

      console.log(`  GitHub search query: "${searchTerms}"`);

      const result = await callTool(
        'github',
        'search_repositories',
        { query: searchTerms || 'MCP server' }
      );
      if (result && result.length > 0) {
        contextParts.push(
          `[GitHub Search Results]:\n${result.substring(0, 2000)}`
        );
      }
    } catch (e) {
      console.log(`  GitHub search skipped: ${e.message}`);
    }
  }

  return contextParts.join('\n\n');
}

// List all connections
function listConnections() {
  return Object.entries(connections).map(
    ([name, conn]) => ({
      name,
      toolCount: conn.tools.length,
      tools: conn.tools.map(t => t.name),
      status: 'connected'
    })
  );
}

module.exports = {
  connectServer, callTool,
  gatherContext, listConnections
};
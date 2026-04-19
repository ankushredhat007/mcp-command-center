// server.js
// Express web server - now with MCP server connections

const express = require('express');
const cors = require('cors');
const { orchestrate, getHistory } = require('./orchestrator');
const { connectServer, listConnections } = require('./mcp-manager');
require('dotenv').config();

const app = express();
const PORT = 3001;

app.use(cors());
app.use(express.json());

// ==========================================
// API ENDPOINT: Start a new task
// ==========================================
async function handleRun() {
    if (!task.trim() || running) return;
    setRunning(true);
    setResult({
      status: 'running',
      currentAgent: 'research',
      agents: []
    });
    setExpanded(null);

    try {
      // Connect to SSE stream for live updates
      const encodedTask = encodeURIComponent(task);
      const eventSource = new EventSource(
        `${API}/orchestrate-stream?task=${encodedTask}`
      );

      eventSource.onmessage = (event) => {
        // Check if stream is done
        if (event.data === '[DONE]') {
          eventSource.close();
          setRunning(false);
          return;
        }

        // Parse the update and refresh the dashboard
        try {
          const update = JSON.parse(event.data);
          setResult(update);

          // If complete or error, stop listening
          if (update.status === 'complete' ||
              update.status === 'error') {
            eventSource.close();
            setRunning(false);
          }
        } catch (e) {
          // Ignore parse errors
        }
      };

      eventSource.onerror = () => {
        eventSource.close();
        setRunning(false);
        setResult(prev => prev?.status === 'complete' ? prev : {
          status: 'error',
          error: 'Connection lost to backend',
          agents: []
        });
      };

    } catch (err) {
      setResult({
        status: 'error',
        error: err.message,
        agents: []
      });
      setRunning(false);
    }
  }

// ==========================================
// API ENDPOINT: Get task history
// ==========================================
app.get('/api/history', (req, res) => {
  res.json(getHistory());
});

// ==========================================
// API ENDPOINT: Health check
// ==========================================
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    version: '1.0.0',
    agents: ['research', 'validation', 'document'],
    mcpConnections: listConnections(),
    timestamp: new Date().toISOString()
  });
});

// ==========================================
// API ENDPOINT: List MCP connections
// ==========================================
app.get('/api/connections', (req, res) => {
  res.json(listConnections());
});

// ==========================================
// API ENDPOINT: Run a single agent
// ==========================================
app.post('/api/run-agent', async (req, res) => {
  const { agentId, message } = req.body;

  if (!agentId || !message) {
    return res.status(400).json({
      error: 'agentId and message are required'
    });
  }

  console.log(`\nRunning agent: ${agentId}`);

  try {
    const { runAgent } = require('./orchestrator');
    const result = await runAgent(agentId, message);
    res.json(result);
  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

// ==========================================
// Start server and connect MCP servers
// ==========================================
async function startServer() {
  // Start the web server first
  app.listen(PORT, () => {
    console.log('');
    console.log('========================================');
    console.log(' MCP COMMAND CENTER - Backend Running');
    console.log(`   http://localhost:${PORT}`);
    console.log('   Agents: Research, Validation, Document');
    console.log('========================================');
    console.log('');
  });

  // Then connect MCP servers
  console.log('Connecting MCP servers...');
  console.log('');

  // Connect GitHub MCP server
  try {
    const path = require('path');
    const githubServerPath = path.join(
      __dirname, 'node_modules',
      '@modelcontextprotocol', 'server-github',
      'dist', 'index.js'
    );
    await connectServer(
      'github',
      'node',
      [githubServerPath],
      { GITHUB_PERSONAL_ACCESS_TOKEN: process.env.GITHUB_TOKEN }
    );
  } catch (err) {
    console.log('  GitHub MCP not connected:', err.message);
    console.log('  (Command Center works without MCP)');
  }

  console.log('');
  console.log('Waiting for tasks...');
}

startServer();
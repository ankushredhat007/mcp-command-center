// orchestrator.js
// The brain: coordinates agents, passes context, handles errors

const Anthropic = require('@anthropic-ai/sdk');
const { AGENTS } = require('./agents');
require('dotenv').config();
const { gatherContext } = require('./mcp-manager');

// Initialize the Claude API client
// This uses your API key from the .env file automatically
const client = new Anthropic.default();

// Store for tracking all running/completed tasks
const taskHistory = [];

// ==========================================
// CORE: Run a single agent
// ==========================================
// This function sends a message to Claude with a
// specific agent's system prompt and returns the response
async function runAgent(agentId, userMessage, mcpContext) {
  const agent = AGENTS[agentId];
  if (!agent) throw new Error(`Unknown agent: ${agentId}`);

  const startTime = Date.now();
  console.log(`\n>> ${agent.emoji} ${agent.name} starting...`);

  try {
    // Build the message to send
    let fullMessage = userMessage;

    // If MCP context is available, prepend it
    // (MCP context = data from connected enterprise tools)
    if (mcpContext && mcpContext.length > 0) {
      fullMessage = [
        'CONTEXT FROM CONNECTED SYSTEMS:',
        mcpContext,
        '',
        'TASK:',
        userMessage
      ].join('\n');
    }

    // Call the Claude API
    // model = which Claude to use (from agents.js)
    // max_tokens = maximum length of response
    // system = the agent's job description
    // messages = what we're asking the agent to do
    const response = await client.messages.create({
      model: agent.model,
      max_tokens: 4096,
      system: agent.systemPrompt,
      messages: [{ role: 'user', content: fullMessage }]
    });

    // Extract the text from Claude's response
    const output = response.content[0].text;
    const duration = ((Date.now() - startTime) / 1000).toFixed(1);
    console.log(`   ${agent.emoji} ${agent.name} done (${duration}s)`);

    // Return a structured result object
    return {
      agentId: agent.id,
      agentName: agent.name,
      status: 'complete',
      output: output,
      durationSeconds: parseFloat(duration),
      timestamp: new Date().toISOString(),
      tokenUsage: {
        input: response.usage.input_tokens,
        output: response.usage.output_tokens
      }
    };

  } catch (error) {
    console.error(`   ❌ ${agent.name} FAILED: ${error.message}`);
    return {
      agentId: agent.id,
      agentName: agent.name,
      status: 'error',
      error: error.message,
      timestamp: new Date().toISOString()
    };
  }
}

// ==========================================
// CORE: Orchestrate the full pipeline
// ==========================================
// This is the main function that runs all 3 agents
// in sequence: Research -> Validation -> Document
// Each agent receives the output of the previous one
async function orchestrate(task) {
  console.log('\n========================================');
  console.log(`TASK: ${task}`);
  console.log('========================================');

  const result = {
    id: `task_${Date.now()}`,
    task: task,
    status: 'running',
    startedAt: new Date().toISOString(),
    agents: [],
    finalOutput: null
  };

  try {
    // ---- STEP 1: RESEARCH ----
    // First agent investigates the topic
    // Gather context from connected MCP servers
    let mcpContext = '';
    try {
      mcpContext = await gatherContext(task);
      if (mcpContext) {
        console.log('  ✅ MCP context gathered');
      }
    } catch (e) {
      console.log('  No MCP context (servers may be offline)');
    }

    result.currentAgent = 'research';
    const researchResult = await runAgent(
      'research',
      `Research this topic thoroughly: ${task}`,
      mcpContext
    );
    result.agents.push(researchResult);

    // Stop if research failed
    if (researchResult.status === 'error') {
      result.status = 'error';
      result.error = 'Research Agent failed';
      return result;
    }

    // ---- STEP 2: VALIDATE ----
    // Second agent reviews the research for accuracy
    // Notice: we pass researchResult.output as input
    result.currentAgent = 'validation';
    const validationResult = await runAgent(
      'validation',
      [
        'Validate the following research output.',
        'Check for accuracy, gaps, and outdated info.',
        '',
        '--- RESEARCH OUTPUT ---',
        researchResult.output,
        '--- END RESEARCH ---'
      ].join('\n')
    );
    result.agents.push(validationResult);

    // Stop if validation failed
    if (validationResult.status === 'error') {
      result.status = 'error';
      result.error = 'Validation Agent failed';
      return result;
    }

    // ---- STEP 3: DOCUMENT ----
    // Third agent creates a polished document
    // It receives BOTH research AND validation feedback
    result.currentAgent = 'document';
    const documentResult = await runAgent(
      'document',
      [
        'Create a polished document from the research',
        'below. Incorporate the validation feedback.',
        '',
        '--- ORIGINAL RESEARCH ---',
        researchResult.output,
        '--- END RESEARCH ---',
        '',
        '--- VALIDATION FEEDBACK ---',
        validationResult.output,
        '--- END VALIDATION ---',
        '',
        'Produce a professional document that addresses',
        'the validation concerns and presents the',
        'research findings clearly.',
      ].join('\n')
    );
    result.agents.push(documentResult);

    // ---- COMPLETE ----
    result.status = 'complete';
    result.currentAgent = null;
    result.finalOutput = documentResult.output;
    result.completedAt = new Date().toISOString();

    // Track how many tokens (words) were used
    // This helps estimate API cost
    const totalInput = result.agents.reduce(
      (sum, a) => sum + (a.tokenUsage?.input || 0), 0);
    const totalOutput = result.agents.reduce(
      (sum, a) => sum + (a.tokenUsage?.output || 0), 0);
    result.totalTokens = {
      input: totalInput,
      output: totalOutput
    };

  } catch (error) {
    result.status = 'error';
    result.error = error.message;
  }

  // Save to history so we can retrieve past tasks
  taskHistory.push(result);
  console.log(`\nTask ${result.status.toUpperCase()}`);
  return result;
}

// Get all past tasks
function getHistory() { return taskHistory; }

// Make these functions available to server.js
module.exports = { orchestrate, getHistory, runAgent };
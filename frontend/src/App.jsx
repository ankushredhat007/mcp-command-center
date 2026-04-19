import { useState } from 'react';
import './App.css';
import ReactMarkdown from 'react-markdown';
const API = 'http://localhost:3001/api';

const AGENT_META = {
  research:   { emoji: '🔍', name: 'Research Agent' },
  validation: { emoji: '✅', name: 'Validation Agent' },
  document:   { emoji: '📄', name: 'Document Agent' },
};

const PIPELINE = ['research', 'validation', 'document'];

function App() {
  const [task, setTask] = useState('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState(null);
  const [expanded, setExpanded] = useState(null);

  function getAgentStatus(agentId) {
    if (!result) return 'waiting';
    const agent = result.agents?.find(a => a.agentId === agentId);
    if (agent) return agent.status;
    if (result.currentAgent === agentId) return 'running';
    return 'waiting';
  }

  function getAgentOutput(agentId) {
    if (!result) return null;
    const agent = result.agents?.find(a => a.agentId === agentId);
    return agent?.output || agent?.error || null;
  }

 async function handleRun() {
    if (!task.trim() || running) return;
    setRunning(true);
    setExpanded(null);

    const agents = [];

    // Helper to call one agent
    async function runOneAgent(agentId, body) {
      setResult({
        status: 'running',
        currentAgent: agentId,
        agents: [...agents],
      });

      const res = await fetch(`${API}/run-agent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      agents.push(data);
      return data;
    }

    try {
      // Step 1: Research
      const research = await runOneAgent('research', {
        agentId: 'research',
        message: `Research this topic thoroughly: ${task}`
      });

      if (research.status === 'error') {
        setResult({ status: 'error', error: research.error, agents });
        setRunning(false);
        return;
      }

      // Step 2: Validation
      const validation = await runOneAgent('validation', {
        agentId: 'validation',
        message: `Validate this research:\n\n${research.output}`
      });

      if (validation.status === 'error') {
        setResult({ status: 'error', error: validation.error, agents });
        setRunning(false);
        return;
      }

      // Step 3: Document
      const document = await runOneAgent('document', {
        agentId: 'document',
        message: `Create a polished document from this research and validation:\n\nRESEARCH:\n${research.output}\n\nVALIDATION:\n${validation.output}`
      });

      setResult({
        status: document.status === 'error' ? 'error' : 'complete',
        agents: agents,
        finalOutput: document.output,
        error: document.error
      });

    } catch (err) {
      setResult({ status: 'error', error: err.message, agents });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="app">
      <div className="header">
        <h1>MCP Command Center</h1>
        <p>Multi-Agent AI Orchestration Dashboard</p>
      </div>

      <div className="task-input-section">
        <input
          className="task-input"
          placeholder="Enter a task, e.g.: Evaluate whether MCP is production-ready for enterprise use"
          value={task}
          onChange={e => setTask(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') handleRun(); }}
          disabled={running}
        />
        <button
          className="run-btn"
          onClick={handleRun}
          disabled={running || !task.trim()}
        >
          {running ? '⏳ Agents Working... (30-90 seconds)' : '▶ Run Orchestration'}
        </button>
      </div>

      {result && (
        <div className="pipeline">
          <div className="pipeline-title">Agent Pipeline</div>
          {PIPELINE.map(agentId => {
            const status = getAgentStatus(agentId);
            const output = getAgentOutput(agentId);
            const meta = AGENT_META[agentId];
            const isExpanded = expanded === agentId;

            return (
              <div key={agentId} className={`agent-card ${status}`}>
                <div
                  className="agent-header"
                  onClick={() => setExpanded(isExpanded ? null : agentId)}
                >
                  <span className="agent-name">
                    {meta.emoji} {meta.name}
                  </span>
                  <span className={`agent-status status-${status}`}>
                    {status.toUpperCase()}
                  </span>
                </div>
                {isExpanded && output && (
                  <div className="agent-output">
                    <ReactMarkdown>{output}</ReactMarkdown>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {result?.status === 'complete' && (
        <div className="final-output">
          <h3>📋 Final Document</h3>
          <div className="final-document"><ReactMarkdown>{result.finalOutput}</ReactMarkdown></div>
        </div>
      )}

      {result?.status === 'error' && (
        <div className="final-output error-output">
          <h3>❌ Error</h3>
          <pre>{result.error}</pre>
        </div>
      )}
    </div>
  );
}

export default App;
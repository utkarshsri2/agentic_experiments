const { MemoryStore } = require("./memoryStore");
const { ToolRegistry } = require("./toolRegistry");
const { BasicAgent } = require("./agent");

class AgentRuntime {
  constructor() {
    this.memory = new MemoryStore();
    this.tools = new ToolRegistry();
    this.tools.registerDefaults();
    this.agent = new BasicAgent(this.tools);
  }

  status() {
    return {
      framework: "basic-agentic-runtime",
      agent: this.agent.name,
      registeredTools: this.tools.list().length,
      sessions: this.memory.listSessions().length
    };
  }

  getTools() {
    return this.tools.list();
  }

  listSessions() {
    return this.memory.listSessions();
  }

  getSession(sessionId) {
    return this.memory.getSession(sessionId);
  }

  liveSnapshot(limit = 10) {
    const sessions = this.memory.listSessionDetails(limit);
    return {
      now: new Date().toISOString(),
      status: this.status(),
      sessions,
      liveAgents: [
        {
          name: this.agent.name,
          state: "ready",
          recentSessions: sessions.length
        }
      ]
    };
  }

  async run({ sessionId, goal, input }) {
    const safeSessionId = sessionId || `session_${Date.now()}`;

    this.memory.addEvent(safeSessionId, {
      type: "goal_received",
      goal,
      input
    });

    const result = await this.agent.execute({
      sessionId: safeSessionId,
      goal,
      input
    });

    this.memory.addEvent(safeSessionId, {
      type: "run_completed",
      result
    });

    return {
      sessionId: safeSessionId,
      ...result
    };
  }
}

module.exports = { AgentRuntime };

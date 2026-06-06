class BasicAgent {
  constructor(toolRegistry) {
    this.toolRegistry = toolRegistry;
    this.name = "basic-agent";
  }

  plan(goal) {
    const text = String(goal || "").toLowerCase();

    if (!text.trim()) {
      return ["echo"];
    }

    const plan = ["extract_keywords"];

    if (text.includes("count") || text.includes("size") || text.includes("length")) {
      plan.push("word_count");
    }

    if (!plan.includes("echo")) {
      plan.push("echo");
    }

    return plan;
  }

  async execute({ sessionId, goal, input }) {
    const toolPlan = this.plan(goal);
    const toolTrace = [];

    for (const toolName of toolPlan) {
      if (!this.toolRegistry.has(toolName)) {
        continue;
      }

      const result = await this.toolRegistry.run(toolName, { sessionId, goal, input });
      toolTrace.push({ tool: toolName, result });
    }

    return {
      agent: this.name,
      goal,
      steps: toolPlan,
      trace: toolTrace,
      summary: `Executed ${toolTrace.length} tool step(s).`
    };
  }
}

module.exports = { BasicAgent };

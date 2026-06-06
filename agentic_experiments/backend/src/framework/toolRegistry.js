class ToolRegistry {
  constructor() {
    this.tools = new Map();
  }

  register(tool) {
    this.tools.set(tool.name, tool);
  }

  registerDefaults() {
    this.register({
      name: "echo",
      description: "Returns the input as-is.",
      handler: async ({ input }) => ({ echoed: input })
    });

    this.register({
      name: "word_count",
      description: "Counts words in a text input.",
      handler: async ({ input }) => {
        const text = typeof input === "string" ? input : JSON.stringify(input);
        const words = text.trim() ? text.trim().split(/\s+/).length : 0;
        return { words };
      }
    });

    this.register({
      name: "extract_keywords",
      description: "Extracts simple keyword candidates from text.",
      handler: async ({ input }) => {
        const text = (typeof input === "string" ? input : JSON.stringify(input)).toLowerCase();
        const tokens = text.match(/[a-z0-9_]{4,}/g) || [];
        const unique = Array.from(new Set(tokens));
        return { keywords: unique.slice(0, 10) };
      }
    });
  }

  list() {
    return Array.from(this.tools.values()).map((tool) => ({
      name: tool.name,
      description: tool.description
    }));
  }

  has(toolName) {
    return this.tools.has(toolName);
  }

  async run(toolName, payload) {
    const tool = this.tools.get(toolName);
    if (!tool) {
      throw new Error(`Unknown tool: ${toolName}`);
    }

    return tool.handler(payload);
  }
}

module.exports = { ToolRegistry };

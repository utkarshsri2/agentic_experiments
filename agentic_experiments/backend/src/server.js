const express = require("express");
const path = require("path");
const { AgentRuntime } = require("./framework/runtime");

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const runtime = new AgentRuntime();

app.use(express.json());
app.use(express.static(PUBLIC_DIR));

app.get("/health", (req, res) => {
  res.status(200).json({
    status: "ok",
    service: "agentic-experiments-backend",
    timestamp: new Date().toISOString()
  });
});

app.get("/framework/status", (req, res) => {
  res.status(200).json(runtime.status());
});

app.get("/framework/tools", (req, res) => {
  res.status(200).json({ tools: runtime.getTools() });
});

app.get("/framework/sessions", (req, res) => {
  res.status(200).json({ sessions: runtime.listSessions() });
});

app.get("/framework/live", (req, res) => {
  res.status(200).json(runtime.liveSnapshot(15));
});

app.get("/framework/sessions/:sessionId", (req, res) => {
  const session = runtime.getSession(req.params.sessionId);
  if (!session) {
    res.status(404).json({ error: "Session not found." });
    return;
  }

  res.status(200).json(session);
});

app.post("/run", async (req, res) => {
  const { experimentId = "unknown", input = null } = req.body || {};

  const result = await runtime.run({
    sessionId: `run_${Date.now()}`,
    goal: `Run experiment ${experimentId}`,
    input
  });

  res.status(200).json({
    runId: result.sessionId,
    experimentId,
    frameworkResult: result
  });
});

app.post("/framework/run", async (req, res) => {
  const { sessionId = null, goal = "", input = null } = req.body || {};

  if (!String(goal || "").trim()) {
    res.status(400).json({ error: "goal is required" });
    return;
  }

  const result = await runtime.run({ sessionId, goal, input });
  res.status(200).json(result);
});

app.get("/agents", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "agents.html"));
});

app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
});

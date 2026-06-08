const express = require("express");
const path = require("path");
const { AgentRuntime } = require("./framework/runtime");
const { RcaWorkflowService } = require("./rcaWorkflowService");

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "..", "public");
const runtime = new AgentRuntime();
const rcaService = new RcaWorkflowService();

function resolveRole(req) {
  const role = String(req.get("x-user-role") || "admin").trim().toLowerCase();
  if (role === "admin") {
    return "admin";
  }

  if (role === "ams" || role === "ams_team" || role === "ams team") {
    return "ams_team";
  }

  return "admin";
}

function ensureRole(req, res, allowed) {
  const role = resolveRole(req);
  if (allowed.includes(role)) {
    return role;
  }

  res.status(403).json({ error: "You do not have permission for this action.", role });
  return null;
}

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

app.get("/rca", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "rca.html"));
});

app.get("/api/rca/state", (req, res) => {
  res.status(200).json(rcaService.getDashboardState());
});

app.get("/api/rca/tickets", (req, res) => {
  const tickets = rcaService.listTickets({
    sources: req.query.sources,
    priorities: req.query.priorities,
    limit: req.query.limit
  });

  res.status(200).json({ tickets });
});

app.get("/api/rca/workflows", (req, res) => {
  res.status(200).json({ workflows: rcaService.listWorkflows() });
});

app.get("/api/rca/workflows/:workflowId", (req, res) => {
  const workflow = rcaService.getWorkflow(req.params.workflowId);
  if (!workflow) {
    res.status(404).json({ error: "Workflow not found." });
    return;
  }

  res.status(200).json({ workflow });
});

app.post("/api/rca/sync", async (req, res) => {
  const result = await rcaService.syncTickets(req.body || {});
  res.status(200).json(result);
});

app.post("/api/rca/workflows", (req, res) => {
  const role = ensureRole(req, res, ["admin"]);
  if (!role) {
    return;
  }

  try {
    const workflow = rcaService.createWorkflow(req.body || {});
    res.status(201).json({ workflow });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

app.patch("/api/rca/workflows/:workflowId", (req, res) => {
  const role = ensureRole(req, res, ["admin"]);
  if (!role) {
    return;
  }

  try {
    const workflow = rcaService.updateWorkflow(req.params.workflowId, req.body || {});
    res.status(200).json({ workflow });
  } catch (error) {
    const status = error.message === "Workflow not found." ? 404 : 400;
    res.status(status).json({ error: error.message });
  }
});

app.post("/api/rca/workflows/:workflowId/page", (req, res) => {
  const role = ensureRole(req, res, ["admin"]);
  if (!role) {
    return;
  }

  try {
    const workflow = rcaService.createRcaPage(req.params.workflowId, req.body || {});
    res.status(200).json({ workflow });
  } catch (error) {
    const status = error.message === "Workflow not found." ? 404 : 400;
    res.status(status).json({ error: error.message });
  }
});

app.post("/api/rca/workflows/:workflowId/kb", (req, res) => {
  const role = ensureRole(req, res, ["admin"]);
  if (!role) {
    return;
  }

  try {
    const workflow = rcaService.createKbArticle(req.params.workflowId, req.body || {});
    res.status(200).json({ workflow });
  } catch (error) {
    const status = error.message === "Workflow not found." ? 404 : 400;
    res.status(status).json({ error: error.message });
  }
});

app.post("/api/rca/workflows/:workflowId/complete", (req, res) => {
  const role = ensureRole(req, res, ["admin"]);
  if (!role) {
    return;
  }

  try {
    const workflow = rcaService.completeWorkflow(req.params.workflowId, req.body || {});
    res.status(200).json({ workflow });
  } catch (error) {
    const status = error.message === "Workflow not found." ? 404 : 400;
    res.status(status).json({ error: error.message });
  }
});

app.post("/api/rca/workflows/:workflowId/confirm", (req, res) => {
  const role = ensureRole(req, res, ["admin", "ams_team"]);
  if (!role) {
    return;
  }

  try {
    const workflow = rcaService.confirmArtifactCreation(req.params.workflowId, {
      ...req.body,
      confirmedBy: req.body?.confirmedBy || (role === "admin" ? "Admin" : "AMS Team")
    });
    res.status(200).json({ workflow });
  } catch (error) {
    const status = error.message === "Workflow not found." ? 404 : 400;
    res.status(status).json({ error: error.message });
  }
});

app.delete("/api/rca/workflows/:workflowId", (req, res) => {
  const role = ensureRole(req, res, ["admin"]);
  if (!role) {
    return;
  }

  try {
    const result = rcaService.deleteWorkflow(req.params.workflowId);
    res.status(200).json(result);
  } catch (error) {
    const status = error.message === "Workflow not found." ? 404 : 400;
    res.status(status).json({ error: error.message });
  }
});

app.listen(PORT, () => {
  console.log(`Backend listening on http://localhost:${PORT}`);
});

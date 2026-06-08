# agentic_experiments

Starter workspace for running and organizing agentic experiments.

## Folder structure

- `experiments/`: Experiment configs, prototypes, and iteration artifacts.
- `prompts/`: Prompt templates and prompt versions.
- `outputs/`: Model outputs, logs, and evaluation snapshots.
- `scripts/`: Utility scripts for running, evaluating, or automating experiments.
- `notes/`: Observations, hypotheses, and experiment summaries.
- `backend/`: Minimal runnable API for health checks and experiment run stubs.
	- `public/`: Basic frontend UI for health checks and run submissions.
	- `src/framework/`: Agent runtime, memory store, tool registry, and base agent.

## Quick start

1. Add your first prompt template in `prompts/`.
2. Create an experiment plan in `experiments/`.
3. Store run outputs in `outputs/`.
4. Keep learnings in `notes/`.

## Run backend

From the repository root:

```bash
npm --prefix agentic_experiments/backend install
npm --prefix agentic_experiments/backend start
```

Available endpoints:

- `GET /health`
- `POST /run`
- `GET /framework/status`
- `GET /framework/tools`
- `GET /framework/sessions`
- `GET /framework/sessions/:sessionId`
- `GET /framework/live`
- `POST /framework/run`

Frontend:

- Open `http://localhost:3000/` after starting the backend.
- Use the Health Check card to call `/health`.
- Use the Run Experiment form to post to `/run`.
- Open `http://localhost:3000/agents` to view live agent and session status.
- Open `http://localhost:3000/rca` to use the RCA command center.

RCA workflow:

- Sync P1/P2 tickets from Jira and ServiceNow.
- Create an RCA workflow from a discovered ticket.
- Capture root cause, contributing factors, corrective actions, validation plan, and quality notes.
- Create an RCA page in Confluence or SNOW.
- Publish a KB article in SNOW once the RCA is complete.

CLI script:

```bash
node agentic_experiments/scripts/rca-flow.js sync --sources jira,snow --priorities P1,P2 --limit 8
node agentic_experiments/scripts/rca-flow.js demo
```

Environment variables for live integrations:

- `JIRA_BASE_URL`, `JIRA_PROJECT_KEY`, `JIRA_EMAIL`, `JIRA_API_TOKEN`
- `SNOW_BASE_URL`, `SNOW_USER`, `SNOW_PASSWORD`
- `CONFLUENCE_BASE_URL`, `CONFLUENCE_SPACE_KEY`
- `RCA_PAGE_TARGET`, `SNOW_KB_BASE_URL`

## Agentic framework

The backend includes a minimal agentic framework with:

- Runtime orchestration (`AgentRuntime`)
- Session memory (`MemoryStore`)
- Tool registration/execution (`ToolRegistry`)
- Base planning/execution agent (`BasicAgent`)

Run a framework task:

```bash
curl -X POST http://localhost:3000/framework/run \
	-H "Content-Type: application/json" \
	-d '{"goal":"Count words in this text","input":"hello from agentic runtime"}'
```

Inspect framework state:

```bash
curl http://localhost:3000/framework/status
curl http://localhost:3000/framework/tools
curl http://localhost:3000/framework/sessions
```

## Run backend with Docker

From the repository root:

```bash
docker build -t agentic-experiments-backend ./agentic_experiments/backend
docker run --rm -p 3000:3000 agentic-experiments-backend
```

This workspace is intentionally lightweight so you can adapt it to your stack quickly.

Architecture document: [ARCHITECTURE.md](ARCHITECTURE.md)

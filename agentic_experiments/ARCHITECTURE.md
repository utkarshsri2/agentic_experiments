# Agentic Experiments Architecture

## Overview

This workspace contains a small Express-based backend, a browser UI, a minimal agentic framework, and an RCA workflow that pulls Jira and ServiceNow tickets, tracks RCA progress, and publishes an RCA page plus a KB article.

The current implementation is intentionally lightweight. It supports local development with mock data when external integrations are not configured, and it can switch to live Jira, ServiceNow, and Confluence/SNOW endpoints through environment variables.

## System Diagram

```mermaid
flowchart LR
  User[User in Browser] --> UI[Frontend UI]
  UI --> API[Express Backend]

  API --> Framework[Agentic Framework]
  API --> RCA[RCA Workflow Service]

  Framework --> Memory[In-memory session store]
  Framework --> Tools[Tool registry]

  RCA --> Jira[Jira REST API]
  RCA --> Snow[ServiceNow REST API]
  RCA --> Confluence[Confluence page target]
  RCA --> Kb[ServiceNow KB target]

  RCA --> Mock[Mock ticket generator]
```

## Main Components

### Backend HTTP Server

The entrypoint is [backend/src/server.js](backend/src/server.js). It hosts the static frontend and exposes these routes:

- Health and experiment routes: `/health`, `/run`, `/framework/*`
- RCA routes: `/rca`, `/api/rca/state`, `/api/rca/tickets`, `/api/rca/workflows`, `/api/rca/sync`, and workflow action endpoints

### Agentic Framework

The existing agentic framework lives under [backend/src/framework](backend/src/framework).

- [runtime.js](backend/src/framework/runtime.js) orchestrates agent execution and memory updates.
- [agent.js](backend/src/framework/agent.js) defines the basic planning/execution agent.
- [toolRegistry.js](backend/src/framework/toolRegistry.js) registers simple tools such as echo, word counting, and keyword extraction.
- [memoryStore.js](backend/src/framework/memoryStore.js) stores sessions and events in memory.

This framework powers the experiment runner and remains separate from the RCA workflow logic.

### RCA Workflow Service

The RCA workflow logic lives in [backend/src/rcaWorkflowService.js](backend/src/rcaWorkflowService.js).

Responsibilities:

- Pull Jira and ServiceNow tickets filtered by source, priority, and limit
- Fall back to mock tickets when live credentials are absent or requests fail
- Create and update RCA workflows
- Track RCA quality and completion
- Create RCA page records for Confluence or SNOW
- Create KB article records in ServiceNow
- Mark workflows complete only after required artifacts exist

### Frontend Dashboard

The RCA UI lives in [backend/public/rca.html](backend/public/rca.html) and [backend/public/rca.js](backend/public/rca.js).

It provides:

- Source and priority filters for ticket sync
- A ticket intake panel
- A workflow board for active RCAs
- Actions to create the RCA page, create the KB article, save RCA details, and complete the workflow

The original experiment runner UI remains at [backend/public/index.html](backend/public/index.html).

### CLI Script

The reusable command-line entrypoint is [scripts/rca-flow.js](scripts/rca-flow.js).

It supports:

- `sync`: pull tickets and print the normalized result set
- `demo`: run a local end-to-end RCA flow using mock data or available integrations
- `state`: print the dashboard snapshot

## Request Flow

### Ticket Sync

1. The dashboard or CLI calls the RCA sync endpoint or script.
2. The service reads the requested sources and priorities.
3. For Jira, it builds a JQL query that includes the configured project key, the selected priorities, and excludes Done issues.
4. For ServiceNow, it queries the incident table with priority filters.
5. If live access is unavailable, it generates mock P1/P2 tickets so the flow still works locally.
6. Tickets are normalized into a common internal shape and stored in memory.

### RCA Creation

1. A user creates an RCA workflow from a discovered ticket.
2. The workflow captures owner, root cause, contributing factors, corrective actions, validation plan, evidence, and notes.
3. The service computes a quality score and completion percentage from the filled fields.

### Page and KB Publishing

1. The user creates the RCA page target, either Confluence or SNOW.
2. The user creates the KB article in ServiceNow once the RCA is ready.
3. The workflow can only be marked complete after both the RCA page and KB article exist.

## Configuration

The backend loads environment variables from [backend/.env](backend/.env).

Required or useful values:

- `PORT`
- `JIRA_BASE_URL`, `JIRA_PROJECT_KEY`, `JIRA_EMAIL`, `JIRA_API_TOKEN`
- `SNOW_BASE_URL`, `SNOW_USER`, `SNOW_PASSWORD`
- `CONFLUENCE_BASE_URL`, `CONFLUENCE_SPACE_KEY`
- `RCA_PAGE_TARGET`, `SNOW_KB_BASE_URL`

If credentials are missing, the system stays usable through mock ticket generation.

## Runtime Model

The app is stateless across restarts.

- The agent framework uses in-memory session and event storage.
- The RCA workflow service keeps tickets, workflows, and activity in memory.
- This is suitable for local development and demoing the flow.
- For production, both areas should move to persistent storage.

## Extension Points

Recommended next additions:

- Persist RCA workflows and ticket sync results to a database
- Add real Jira and ServiceNow create/update APIs instead of only read/simulated flow
- Replace the in-memory memory store with a durable backing store
- Add authentication and role-based access to the RCA dashboard
- Add webhooks or scheduled sync jobs for ticket discovery

## Operational Notes

- Start the backend from `agentic_experiments/backend`.
- The app serves the main dashboard at `/` and the RCA dashboard at `/rca`.
- The CLI script can be used to exercise the RCA flow without the browser UI.

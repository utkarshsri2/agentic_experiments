function prettyJson(value) {
  return JSON.stringify(value, null, 2);
}

function multiSelectValues(select) {
  return Array.from(select.selectedOptions).map((option) => option.value);
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function requestJson(url, options) {
  const headers = {
    "Content-Type": "application/json",
    "x-user-role": appState.role || "ams_team",
    ...(options && options.headers ? options.headers : {})
  };

  const response = await fetch(url, {
    headers,
    ...options
  });

  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload.error || `Request failed with ${response.status}`);
  }

  return payload;
}

const metricsEl = document.getElementById("metrics");
const ticketListEl = document.getElementById("ticketList");
const workflowListEl = document.getElementById("workflowList");
const activityEl = document.getElementById("activity");
const syncButton = document.getElementById("syncTicketsButton");
const refreshButton = document.getElementById("refreshButton");
const syncForm = document.getElementById("syncForm");
const roleSelect = document.getElementById("roleSelect");
const roleHint = document.getElementById("roleHint");

let appState = {
  role: roleSelect ? roleSelect.value : "ams_team",
  config: {},
  metrics: {},
  tickets: [],
  workflows: [],
  activity: []
};

function isAdmin() {
  return appState.role === "admin";
}

function roleName() {
  return isAdmin() ? "Admin" : "AMS Team";
}

function updateRoleHint() {
  if (!roleHint) {
    return;
  }

  roleHint.textContent = isAdmin()
    ? "Admin: full RCA management including create, update, and delete."
    : "AMS Team: sync data and confirm RCA/KB creation only.";
}

function statusClass(workflow) {
  if (workflow.status === "completed") {
    return "success";
  }

  if (workflow.status === "kb_ready" || workflow.rcaPage) {
    return "warn";
  }

  return "danger";
}

function renderMetrics(metrics) {
  const items = [
    ["Tickets discovered", metrics.discoveredTickets || 0],
    ["Active RCAs", metrics.totalWorkflows || 0],
    ["Pages created", metrics.createdPages || 0],
    ["KB articles", metrics.createdKb || 0],
    ["Avg. quality", `${metrics.averageQuality || 0}%`],
    ["Avg. completion", `${metrics.averageCompletion || 0}%`]
  ];

  metricsEl.innerHTML = items
    .map(
      ([label, value]) => `
        <article class="metric">
          <span>${escapeHtml(label)}</span>
          <strong>${escapeHtml(value)}</strong>
        </article>`
    )
    .join("");
}

function renderActivity(items) {
  if (!items.length) {
    activityEl.innerHTML = '<div class="activity-item"><p class="activity-desc">No workflow activity yet. Sync tickets to start the RCA flow.</p></div>';
    return;
  }

  activityEl.innerHTML = items
    .map((item) => `
      <article class="activity-item">
        <div class="activity-top">
          <strong>${escapeHtml(item.type.replace(/_/g, " "))}</strong>
          <span class="tag">${new Date(item.timestamp).toLocaleString()}</span>
        </div>
        <p class="activity-desc">${escapeHtml(prettyJson(item.details))}</p>
      </article>`)
    .join("");
}

function ticketCard(ticket) {
  const createAction = isAdmin()
    ? `<button class="btn btn-primary" data-action="create-workflow" data-ticket-id="${escapeHtml(ticket.id)}">Create RCA</button>`
    : "";

  return `
    <article class="ticket-card">
      <div class="ticket-meta">
        <div>
          <div class="tag-row">
            <span class="tag">${escapeHtml(ticket.sourceLabel)}</span>
            <span class="tag">${escapeHtml(ticket.priority)}</span>
            <span class="tag">${escapeHtml(ticket.status)}</span>
          </div>
          <h3 class="ticket-title">${escapeHtml(ticket.title)}</h3>
        </div>
        <span class="tag">${escapeHtml(ticket.externalId)}</span>
      </div>
      <p class="ticket-desc">${escapeHtml(ticket.shortDescription || "No description provided.")}</p>
      <div class="mini-actions">
        ${createAction}
        ${ticket.url ? `<a class="btn btn-secondary" href="${escapeHtml(ticket.url)}" target="_blank" rel="noreferrer">Open ticket</a>` : ""}
      </div>
    </article>`;
}

function workflowCard(workflow) {
  const pageLink = workflow.rcaPage?.url ? `<a class="btn btn-secondary" href="${escapeHtml(workflow.rcaPage.url)}" target="_blank" rel="noreferrer">Open RCA page</a>` : "";
  const kbLink = workflow.kbArticle?.url ? `<a class="btn btn-secondary" href="${escapeHtml(workflow.kbArticle.url)}" target="_blank" rel="noreferrer">Open KB article</a>` : "";
  const rcaConfirmed = workflow.confirmations?.rca;
  const kbConfirmed = workflow.confirmations?.kb;
  const confirmationTags = [
    rcaConfirmed ? `<span class="status-pill info">RCA confirmed by ${escapeHtml(rcaConfirmed.confirmedBy)}</span>` : "",
    kbConfirmed ? `<span class="status-pill info">KB confirmed by ${escapeHtml(kbConfirmed.confirmedBy)}</span>` : ""
  ]
    .filter(Boolean)
    .join("");

  const adminActions = `
    <button type="submit" class="btn btn-primary">Save RCA</button>
    <button type="button" class="btn btn-secondary" data-action="create-page" data-workflow-id="${escapeHtml(workflow.id)}">Create RCA page</button>
    <button type="button" class="btn btn-secondary" data-action="create-kb" data-workflow-id="${escapeHtml(workflow.id)}">Create KB article</button>
    <button type="button" class="btn btn-secondary" data-action="complete-workflow" data-workflow-id="${escapeHtml(workflow.id)}">Mark complete</button>
    <button type="button" class="btn btn-danger" data-action="delete-workflow" data-workflow-id="${escapeHtml(workflow.id)}">Delete record</button>
  `;

  const amsActions = `
    <button type="button" class="btn btn-secondary" data-action="confirm-rca" data-workflow-id="${escapeHtml(workflow.id)}" ${!workflow.rcaPage || rcaConfirmed ? "disabled" : ""}>Confirm RCA creation</button>
    <button type="button" class="btn btn-secondary" data-action="confirm-kb" data-workflow-id="${escapeHtml(workflow.id)}" ${!workflow.kbArticle || kbConfirmed ? "disabled" : ""}>Confirm KB creation</button>
  `;

  const formFieldsDisabled = isAdmin() ? "" : "disabled";

  return `
    <article class="workflow-card">
      <div class="workflow-meta">
        <div>
          <div class="status-row">
            <span class="status-pill ${statusClass(workflow)}">${escapeHtml(workflow.statusLabel)}</span>
            <span class="status-pill">${escapeHtml(workflow.ticket.sourceLabel)}</span>
            <span class="status-pill">${escapeHtml(workflow.ticket.priority)}</span>
            ${confirmationTags}
          </div>
          <h3 class="workflow-title">${escapeHtml(workflow.title)}</h3>
          <p class="workflow-desc">${escapeHtml(workflow.ticket.title)} - ${escapeHtml(workflow.ticket.externalId)}</p>
        </div>
        <div class="tag-row">
          <span class="tag">Quality ${escapeHtml(workflow.qualityScore)}%</span>
          <span class="tag">${escapeHtml(workflow.progressLabel)}</span>
        </div>
      </div>

      <div class="progress-shell">
        <div class="progress-bar">
          <div class="progress-fill" style="width: ${workflow.completionPercent}%"></div>
        </div>
      </div>

      <form class="workflow-form" data-workflow-id="${escapeHtml(workflow.id)}">
        <div class="two-col">
          <label>Owner
            <input name="owner" value="${escapeHtml(workflow.owner)}" ${formFieldsDisabled} />
          </label>
          <label>Completion %
            <input name="completionPercent" type="number" min="0" max="100" value="${escapeHtml(workflow.completionPercent)}" ${formFieldsDisabled} />
          </label>
        </div>

        <label>Root cause
          <textarea name="rootCause" ${formFieldsDisabled}>${escapeHtml(workflow.rootCause)}</textarea>
        </label>
        <label>Contributing factors
          <textarea name="contributingFactors" ${formFieldsDisabled}>${escapeHtml(workflow.contributingFactors)}</textarea>
        </label>
        <label>Corrective actions
          <textarea name="correctiveActions" ${formFieldsDisabled}>${escapeHtml(workflow.correctiveActions)}</textarea>
        </label>
        <label>Validation plan
          <textarea name="validationPlan" ${formFieldsDisabled}>${escapeHtml(workflow.validationPlan)}</textarea>
        </label>
        <label>Quality notes
          <textarea name="qualityNotes" ${formFieldsDisabled}>${escapeHtml(workflow.qualityNotes || "")}</textarea>
        </label>

        <div class="mini-actions">
          ${isAdmin() ? adminActions : amsActions}
          ${pageLink}
          ${kbLink}
        </div>
      </form>
    </article>`;
}

function renderTickets(tickets) {
  if (!tickets.length) {
    ticketListEl.innerHTML = '<div class="ticket-card"><p class="ticket-desc">No tickets in the pool yet. Sync Jira and ServiceNow to discover P1/P2 items.</p></div>';
    return;
  }

  ticketListEl.innerHTML = tickets.map(ticketCard).join("");
}

function renderWorkflows(workflows) {
  if (!workflows.length) {
    workflowListEl.innerHTML = '<div class="workflow-card"><p class="workflow-desc">No RCA workflows created yet.</p></div>';
    return;
  }

  workflowListEl.innerHTML = workflows.map(workflowCard).join("");
}

async function loadState() {
  const payload = await requestJson("/api/rca/state");
  appState = payload;
  renderMetrics(payload.metrics || {});
  renderTickets(payload.tickets || []);
  renderWorkflows(payload.workflows || []);
  renderActivity(payload.activity || []);
}

async function syncTickets() {
  const payload = await requestJson("/api/rca/sync", {
    method: "POST",
    body: JSON.stringify({
      sources: multiSelectValues(document.getElementById("sources")),
      priorities: multiSelectValues(document.getElementById("priorities")),
      limit: document.getElementById("limit").value
    })
  });

  appState.metrics = payload.metrics;
  appState.config = payload.config;
  await loadState();
}

function formPayload(form) {
  const data = new FormData(form);
  return {
    owner: data.get("owner"),
    completionPercent: data.get("completionPercent"),
    rootCause: data.get("rootCause"),
    contributingFactors: data.get("contributingFactors"),
    correctiveActions: data.get("correctiveActions"),
    validationPlan: data.get("validationPlan"),
    qualityNotes: data.get("qualityNotes")
  };
}

ticketListEl.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action='create-workflow']");
  if (!button) {
    return;
  }

  if (!isAdmin()) {
    return;
  }

  const ticketId = button.getAttribute("data-ticket-id");
  const ticket = appState.tickets.find((item) => item.id === ticketId);
  if (!ticket) {
    return;
  }

  button.disabled = true;
  try {
    await requestJson("/api/rca/workflows", {
      method: "POST",
      body: JSON.stringify({ ticket })
    });
    await loadState();
  } finally {
    button.disabled = false;
  }
});

workflowListEl.addEventListener("submit", async (event) => {
  const form = event.target.closest("form[data-workflow-id]");
  if (!form) {
    return;
  }

  if (!isAdmin()) {
    event.preventDefault();
    return;
  }

  event.preventDefault();
  const workflowId = form.getAttribute("data-workflow-id");
  await requestJson(`/api/rca/workflows/${workflowId}`, {
    method: "PATCH",
    body: JSON.stringify(formPayload(form))
  });
  await loadState();
});

workflowListEl.addEventListener("click", async (event) => {
  const target = event.target.closest("button[data-action]");
  if (!target) {
    return;
  }

  const workflowId = target.getAttribute("data-workflow-id");
  const action = target.getAttribute("data-action");
  const form = workflowListEl.querySelector(`form[data-workflow-id="${workflowId}"]`);

  target.disabled = true;
  try {
    if (action === "create-page") {
      await requestJson(`/api/rca/workflows/${workflowId}/page`, {
        method: "POST",
        body: JSON.stringify({ target: appState.config.pageTarget || "confluence" })
      });
    } else if (action === "create-kb") {
      await requestJson(`/api/rca/workflows/${workflowId}/kb`, {
        method: "POST",
        body: JSON.stringify({})
      });
    } else if (action === "complete-workflow") {
      await requestJson(`/api/rca/workflows/${workflowId}/complete`, {
        method: "POST",
        body: JSON.stringify({ summary: form ? form.querySelector("textarea[name='qualityNotes']").value : "" })
      });
    } else if (action === "delete-workflow") {
      const shouldDelete = window.confirm("Delete this RCA record?");
      if (!shouldDelete) {
        return;
      }

      await requestJson(`/api/rca/workflows/${workflowId}`, {
        method: "DELETE"
      });
    } else if (action === "confirm-rca") {
      await requestJson(`/api/rca/workflows/${workflowId}/confirm`, {
        method: "POST",
        body: JSON.stringify({ artifact: "rca", confirmedBy: roleName() })
      });
    } else if (action === "confirm-kb") {
      await requestJson(`/api/rca/workflows/${workflowId}/confirm`, {
        method: "POST",
        body: JSON.stringify({ artifact: "kb", confirmedBy: roleName() })
      });
    }

    await loadState();
  } finally {
    target.disabled = false;
  }
});

syncButton.addEventListener("click", async () => {
  syncButton.disabled = true;
  syncButton.textContent = "Syncing...";
  try {
    await syncTickets();
  } finally {
    syncButton.disabled = false;
    syncButton.textContent = "Sync sources";
  }
});

refreshButton.addEventListener("click", loadState);

syncForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  await syncTickets();
});

if (roleSelect) {
  roleSelect.addEventListener("change", async () => {
    appState.role = roleSelect.value;
    updateRoleHint();
    await loadState();
  });
}

updateRoleHint();

loadState().catch((error) => {
  metricsEl.innerHTML = `<article class="metric"><span>Dashboard error</span><strong>Failed</strong></article>`;
  ticketListEl.innerHTML = `<div class="ticket-card"><p class="ticket-desc">${escapeHtml(error.message)}</p></div>`;
});
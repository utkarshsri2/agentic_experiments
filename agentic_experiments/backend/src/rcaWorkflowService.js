const { randomUUID } = require("crypto");

function parseList(value) {
  if (Array.isArray(value)) {
    return value.map((item) => String(item).trim()).filter(Boolean);
  }

  if (typeof value === "string") {
    return value
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }

  return [];
}

function toInt(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function safeText(value, fallback = "") {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function formatPriority(priority) {
  const text = safeText(priority, "P2").toUpperCase();
  if (text === "1") return "P1";
  if (text === "2") return "P2";
  return text.startsWith("P") ? text : `P${text}`;
}

function normalizeSource(source) {
  const text = safeText(source, "jira").toLowerCase();
  return text === "snow" || text === "servicenow" ? "snow" : "jira";
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function buildExternalUrl(baseUrl, path) {
  if (!baseUrl) {
    return null;
  }

  const trimmed = String(baseUrl).replace(/\/$/, "");
  return `${trimmed}${path}`;
}

function createMockTickets(source, priorities, limit) {
  const pool = [];
  const sourceLabel = source === "snow" ? "ServiceNow" : "Jira";
  const counts = Math.max(limit, priorities.length || 2);

  for (let index = 0; index < counts; index += 1) {
    const priority = formatPriority(priorities[index % priorities.length] || (index % 2 === 0 ? "P1" : "P2"));
    pool.push({
      externalId: `${source.toUpperCase()}-${source === "snow" ? "INC" : "PROJ"}-${1900 + index}`,
      source,
      sourceLabel,
      priority,
      title: `${sourceLabel} outage follow-up ${index + 1}`,
      shortDescription: `Mock ${priority} incident pulled from ${sourceLabel}.`,
      status: index % 2 === 0 ? "In Progress" : "Open",
      assignee: index % 2 === 0 ? "On-call engineer" : "Unassigned",
      updatedAt: new Date(Date.now() - index * 3600000).toISOString(),
      url: null,
      labels: [priority.toLowerCase(), source]
    });
  }

  return pool.slice(0, limit);
}

function scoreWorkflow(workflow) {
  const checklist = [
    Boolean(safeText(workflow.rootCause)),
    Boolean(safeText(workflow.contributingFactors)),
    Boolean(safeText(workflow.correctiveActions)),
    Boolean(safeText(workflow.validationPlan)),
    (workflow.evidence || []).length > 0,
    Boolean(safeText(workflow.owner)),
    Boolean(workflow.rcaPage && workflow.rcaPage.url),
    Boolean(workflow.kbArticle && workflow.kbArticle.url)
  ];

  const completed = checklist.filter(Boolean).length;
  const qualityScore = Math.round((completed / checklist.length) * 100);
  const completionBase = workflow.kbArticle ? 100 : workflow.rcaPage ? 80 : workflow.evidence.length > 0 ? 55 : 25;
  const completionPercent = clamp(
    Math.max(completionBase, toInt(workflow.completionPercent, completionBase)),
    0,
    100
  );

  return {
    qualityScore,
    completionPercent,
    checklist
  };
}

class RcaWorkflowService {
  constructor(options = {}) {
    this.options = {
      jiraBaseUrl: options.jiraBaseUrl || process.env.JIRA_BASE_URL || "",
      jiraProjectKey: options.jiraProjectKey || process.env.JIRA_PROJECT_KEY || "",
      jiraEmail: options.jiraEmail || process.env.JIRA_EMAIL || "",
      jiraToken: options.jiraToken || process.env.JIRA_API_TOKEN || "",
      snowBaseUrl: options.snowBaseUrl || process.env.SNOW_BASE_URL || "",
      snowUser: options.snowUser || process.env.SNOW_USER || "",
      snowPassword: options.snowPassword || process.env.SNOW_PASSWORD || "",
      rcaPageTarget: options.rcaPageTarget || process.env.RCA_PAGE_TARGET || "confluence",
      confluenceBaseUrl: options.confluenceBaseUrl || process.env.CONFLUENCE_BASE_URL || "",
      confluenceSpaceKey: options.confluenceSpaceKey || process.env.CONFLUENCE_SPACE_KEY || "RCA",
      snowKbBaseUrl: options.snowKbBaseUrl || process.env.SNOW_KB_BASE_URL || process.env.SNOW_BASE_URL || ""
    };

    this.tickets = new Map();
    this.workflows = new Map();
    this.activity = [];
    this.lastSync = null;
  }

  getConfigSnapshot() {
    return {
      jiraConnected: Boolean(this.options.jiraBaseUrl && this.options.jiraToken && this.options.jiraEmail),
      snowConnected: Boolean(this.options.snowBaseUrl && this.options.snowUser && this.options.snowPassword),
      confluenceConnected: Boolean(this.options.confluenceBaseUrl),
      pageTarget: this.options.rcaPageTarget,
      kbTarget: this.options.snowKbBaseUrl ? "snow" : "demo"
    };
  }

  getDashboardState() {
    const workflows = this.listWorkflows();
    const tickets = this.listTickets({ limit: 20 });
    const metrics = this.getMetrics();

    return {
      now: new Date().toISOString(),
      config: this.getConfigSnapshot(),
      metrics,
      tickets,
      workflows,
      activity: this.activity.slice(0, 12),
      lastSync: this.lastSync
    };
  }

  getMetrics() {
    const workflows = this.listWorkflows();
    const totalWorkflows = workflows.length;
    const openRcas = workflows.filter((workflow) => workflow.status !== "completed").length;
    const createdPages = workflows.filter((workflow) => workflow.rcaPage && workflow.rcaPage.url).length;
    const createdKb = workflows.filter((workflow) => workflow.kbArticle && workflow.kbArticle.url).length;
    const averageQuality = totalWorkflows
      ? Math.round(workflows.reduce((sum, workflow) => sum + workflow.qualityScore, 0) / totalWorkflows)
      : 0;
    const averageCompletion = totalWorkflows
      ? Math.round(workflows.reduce((sum, workflow) => sum + workflow.completionPercent, 0) / totalWorkflows)
      : 0;

    return {
      discoveredTickets: this.tickets.size,
      totalWorkflows,
      openRcas,
      createdPages,
      createdKb,
      averageQuality,
      averageCompletion
    };
  }

  async syncTickets(request = {}) {
    const sources = parseList(request.sources).map(normalizeSource);
    const priorities = parseList(request.priorities).map(formatPriority);
    const limit = clamp(toInt(request.limit, 8), 1, 25);
    const selectedSources = sources.length ? sources : ["jira", "snow"];
    const selectedPriorities = priorities.length ? priorities : ["P1", "P2"];

    const discovered = [];

    for (const source of selectedSources) {
      const tickets = await this.pullTicketsFromSource(source, selectedPriorities, limit);
      for (const ticket of tickets) {
        const key = this.ticketKey(ticket.source, ticket.externalId);
        if (this.tickets.has(key)) {
          continue;
        }

        const normalized = {
          ...ticket,
          id: key,
          priority: formatPriority(ticket.priority),
          source: normalizeSource(ticket.source),
          discoveredAt: new Date().toISOString()
        };

        this.tickets.set(key, normalized);
        discovered.push(normalized);
      }
    }

    this.lastSync = new Date().toISOString();
    this.recordActivity("sync_completed", {
      ticketCount: discovered.length,
      sources: selectedSources,
      priorities: selectedPriorities
    });

    return {
      syncedAt: this.lastSync,
      tickets: discovered,
      metrics: this.getMetrics(),
      config: this.getConfigSnapshot()
    };
  }

  async pullTicketsFromSource(source, priorities, limit) {
    const normalizedSource = normalizeSource(source);

    if (normalizedSource === "jira") {
      const liveTickets = await this.tryPullJiraTickets(priorities, limit);
      return liveTickets.length ? liveTickets : createMockTickets("jira", priorities, limit);
    }

    const liveTickets = await this.tryPullSnowTickets(priorities, limit);
    return liveTickets.length ? liveTickets : createMockTickets("snow", priorities, limit);
  }

  async tryPullJiraTickets(priorities, limit) {
    if (!this.getConfigSnapshot().jiraConnected) {
      return [];
    }

    try {
      const queryParts = [
        `project=${this.options.jiraProjectKey}`,
        `priority in (${priorities.join(",")})`,
        'status != Done'
      ];
      const jql = encodeURIComponent(queryParts.join(" AND "));
      const url = `${this.options.jiraBaseUrl.replace(/\/$/, "")}/rest/api/3/search?jql=${jql}&maxResults=${limit}&fields=summary,priority,status,assignee,updated,description`;
      const payload = await this.requestJson(url, {
        headers: this.jiraHeaders()
      });

      return (payload.issues || []).map((issue) => ({
        externalId: issue.key,
        source: "jira",
        sourceLabel: "Jira",
        priority: formatPriority(issue.fields?.priority?.name || "P2"),
        title: issue.fields?.summary || issue.key,
        shortDescription: issue.fields?.description || issue.fields?.summary || "",
        status: issue.fields?.status?.name || "Open",
        assignee: issue.fields?.assignee?.displayName || "Unassigned",
        updatedAt: issue.fields?.updated || new Date().toISOString(),
        url: buildExternalUrl(this.options.jiraBaseUrl, `/browse/${issue.key}`),
        labels: ["jira", formatPriority(issue.fields?.priority?.name || "P2").toLowerCase()]
      }));
    } catch (error) {
      this.recordActivity("jira_pull_failed", { message: error.message });
      return [];
    }
  }

  async tryPullSnowTickets(priorities, limit) {
    if (!this.getConfigSnapshot().snowConnected) {
      return [];
    }

    try {
      const priorityQuery = priorities.map((priority) => priority.replace(/^P/, "")).join(",");
      const url = `${this.options.snowBaseUrl.replace(/\/$/, "")}/api/now/table/incident?sysparm_limit=${limit}&sysparm_query=priorityIN${priorityQuery}^ORDERBYDESCsys_updated_on&sysparm_fields=sys_id,number,short_description,priority,state,assigned_to,sys_updated_on`;
      const payload = await this.requestJson(url, {
        headers: this.snowHeaders()
      });

      return (payload.result || []).map((record) => ({
        externalId: record.number || record.sys_id,
        source: "snow",
        sourceLabel: "ServiceNow",
        priority: formatPriority(record.priority || "P2"),
        title: record.short_description || record.number || record.sys_id,
        shortDescription: record.short_description || "",
        status: record.state || "Open",
        assignee: record.assigned_to?.display_value || record.assigned_to || "Unassigned",
        updatedAt: record.sys_updated_on || new Date().toISOString(),
        url: buildExternalUrl(this.options.snowBaseUrl, `/nav_to.do?uri=incident.do?sys_id=${record.sys_id}`),
        labels: ["snow", formatPriority(record.priority || "P2").toLowerCase()]
      }));
    } catch (error) {
      this.recordActivity("snow_pull_failed", { message: error.message });
      return [];
    }
  }

  async requestJson(url, options = {}) {
    if (typeof fetch !== "function") {
      throw new Error("Global fetch is not available in this Node runtime.");
    }

    const response = await fetch(url, {
      ...options,
      headers: {
        Accept: "application/json",
        ...(options.headers || {})
      }
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Request failed with ${response.status}: ${body.slice(0, 160)}`);
    }

    return response.json();
  }

  jiraHeaders() {
    return {
      Authorization: `Basic ${Buffer.from(`${this.options.jiraEmail}:${this.options.jiraToken}`).toString("base64")}`,
      "Content-Type": "application/json"
    };
  }

  snowHeaders() {
    const token = Buffer.from(`${this.options.snowUser}:${this.options.snowPassword}`).toString("base64");
    return {
      Authorization: `Basic ${token}`,
      "Content-Type": "application/json"
    };
  }

  ticketKey(source, externalId) {
    return `${normalizeSource(source)}:${externalId}`;
  }

  listTickets(filters = {}) {
    const sources = parseList(filters.sources).map(normalizeSource);
    const priorities = parseList(filters.priorities).map(formatPriority);
    const limit = clamp(toInt(filters.limit, 20), 1, 50);

    return Array.from(this.tickets.values())
      .filter((ticket) => !sources.length || sources.includes(ticket.source))
      .filter((ticket) => !priorities.length || priorities.includes(ticket.priority))
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .slice(0, limit);
  }

  listWorkflows() {
    return Array.from(this.workflows.values())
      .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))
      .map((workflow) => this.decorateWorkflow(workflow));
  }

  getWorkflow(workflowId) {
    const workflow = this.workflows.get(workflowId);
    return workflow ? this.decorateWorkflow(workflow) : null;
  }

  createWorkflow(payload = {}) {
    const ticket = this.resolveTicket(payload);
    if (!ticket) {
      throw new Error("A valid ticketId or ticket payload is required.");
    }

    const workflowId = payload.workflowId || `rca_${randomUUID()}`;
    const existing = this.workflows.get(workflowId);
    if (existing) {
      return this.decorateWorkflow(existing);
    }

    const workflow = {
      id: workflowId,
      ticket,
      title: payload.title || `${ticket.priority} RCA for ${ticket.externalId}`,
      owner: safeText(payload.owner, ticket.assignee || "Unassigned"),
      status: "triage",
      rcaPage: null,
      kbArticle: null,
      rootCause: safeText(payload.rootCause),
      contributingFactors: safeText(payload.contributingFactors),
      correctiveActions: safeText(payload.correctiveActions),
      validationPlan: safeText(payload.validationPlan),
      evidence: Array.isArray(payload.evidence) ? payload.evidence.filter(Boolean) : [],
      completionPercent: toInt(payload.completionPercent, 20),
      qualityNotes: safeText(payload.qualityNotes),
      confirmations: {
        rca: null,
        kb: null
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      history: []
    };

    const scored = scoreWorkflow(workflow);
    workflow.qualityScore = scored.qualityScore;
    workflow.completionPercent = scored.completionPercent;
    workflow.history.push({ type: "created", timestamp: workflow.createdAt });

    this.workflows.set(workflowId, workflow);
    this.recordActivity("workflow_created", { workflowId, ticketId: ticket.externalId });
    return this.decorateWorkflow(workflow);
  }

  updateWorkflow(workflowId, patch = {}) {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error("Workflow not found.");
    }

    workflow.title = safeText(patch.title, workflow.title);
    workflow.owner = safeText(patch.owner, workflow.owner);
    workflow.rootCause = safeText(patch.rootCause, workflow.rootCause);
    workflow.contributingFactors = safeText(patch.contributingFactors, workflow.contributingFactors);
    workflow.correctiveActions = safeText(patch.correctiveActions, workflow.correctiveActions);
    workflow.validationPlan = safeText(patch.validationPlan, workflow.validationPlan);
    workflow.qualityNotes = safeText(patch.qualityNotes, workflow.qualityNotes);
    workflow.evidence = Array.isArray(patch.evidence) ? patch.evidence.filter(Boolean) : workflow.evidence;

    if (patch.completionPercent !== undefined) {
      workflow.completionPercent = toInt(patch.completionPercent, workflow.completionPercent);
    }

    if (patch.status) {
      workflow.status = safeText(patch.status, workflow.status);
    }

    workflow.updatedAt = new Date().toISOString();
    const scored = scoreWorkflow(workflow);
    workflow.qualityScore = scored.qualityScore;
    workflow.completionPercent = scored.completionPercent;
    workflow.history.push({ type: "updated", timestamp: workflow.updatedAt, patch: Object.keys(patch) });

    this.recordActivity("workflow_updated", { workflowId });
    return this.decorateWorkflow(workflow);
  }

  createRcaPage(workflowId, patch = {}) {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error("Workflow not found.");
    }

    const pageId = patch.pageId || `page_${randomUUID()}`;
    const target = safeText(patch.target, this.options.rcaPageTarget).toLowerCase();
    const pageUrl =
      target === "snow"
        ? buildExternalUrl(this.options.snowBaseUrl, `/now/nav/ui/classic/params/target/rca_page.do?sys_id=${pageId}`)
        : buildExternalUrl(
            this.options.confluenceBaseUrl,
            `/wiki/spaces/${encodeURIComponent(this.options.confluenceSpaceKey)}/pages/${pageId}`
          );

    workflow.rcaPage = {
      id: pageId,
      target,
      title: safeText(patch.title, `${workflow.title} RCA`),
      url: pageUrl || `${target}://${pageId}`,
      status: "created",
      createdAt: new Date().toISOString()
    };

    workflow.status = workflow.status === "triage" ? "drafting" : workflow.status;
    workflow.updatedAt = new Date().toISOString();
    const scored = scoreWorkflow(workflow);
    workflow.qualityScore = scored.qualityScore;
    workflow.completionPercent = scored.completionPercent;
    workflow.history.push({ type: "rca_page_created", timestamp: workflow.updatedAt, target });
    this.recordActivity("rca_page_created", { workflowId, target });

    return this.decorateWorkflow(workflow);
  }

  createKbArticle(workflowId, patch = {}) {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error("Workflow not found.");
    }

    const kbId = patch.articleId || `kb_${randomUUID()}`;
    const kbBaseUrl = this.options.snowKbBaseUrl || this.options.snowBaseUrl;
    workflow.kbArticle = {
      id: kbId,
      title: safeText(patch.title, `${workflow.title} KB Article`),
      url: buildExternalUrl(kbBaseUrl, `/kb_view.do?sysparm_article=${kbId}`) || `snow://${kbId}`,
      status: "published",
      createdAt: new Date().toISOString()
    };

    workflow.status = "kb_ready";
    workflow.updatedAt = new Date().toISOString();
    workflow.completionPercent = 100;
    const scored = scoreWorkflow(workflow);
    workflow.qualityScore = scored.qualityScore;
    workflow.history.push({ type: "kb_article_created", timestamp: workflow.updatedAt });
    this.recordActivity("kb_article_created", { workflowId, kbId });

    return this.decorateWorkflow(workflow);
  }

  completeWorkflow(workflowId, patch = {}) {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error("Workflow not found.");
    }

    if (!workflow.kbArticle || !workflow.rcaPage) {
      throw new Error("Create the RCA page and KB article before completing the workflow.");
    }

    workflow.status = "completed";
    workflow.completionPercent = 100;
    if (patch.summary) {
      workflow.qualityNotes = safeText(patch.summary, workflow.qualityNotes);
    }

    workflow.updatedAt = new Date().toISOString();
    const scored = scoreWorkflow(workflow);
    workflow.qualityScore = scored.qualityScore;
    workflow.history.push({ type: "completed", timestamp: workflow.updatedAt });
    this.recordActivity("workflow_completed", { workflowId });

    return this.decorateWorkflow(workflow);
  }

  deleteWorkflow(workflowId) {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error("Workflow not found.");
    }

    this.workflows.delete(workflowId);
    this.recordActivity("workflow_deleted", {
      workflowId,
      ticketId: workflow.ticket?.externalId || null
    });

    return { deleted: true, workflowId };
  }

  confirmArtifactCreation(workflowId, payload = {}) {
    const workflow = this.workflows.get(workflowId);
    if (!workflow) {
      throw new Error("Workflow not found.");
    }

    const artifact = safeText(payload.artifact).toLowerCase();
    const confirmedBy = safeText(payload.confirmedBy, "AMS Team");
    const timestamp = new Date().toISOString();

    if (!workflow.confirmations) {
      workflow.confirmations = {
        rca: null,
        kb: null
      };
    }

    if (artifact === "rca") {
      if (!workflow.rcaPage) {
        throw new Error("Create the RCA page before confirmation.");
      }

      workflow.confirmations.rca = {
        confirmedBy,
        confirmedAt: timestamp
      };
      workflow.history.push({ type: "rca_creation_confirmed", timestamp, confirmedBy });
      this.recordActivity("rca_creation_confirmed", { workflowId, confirmedBy });
    } else if (artifact === "kb") {
      if (!workflow.kbArticle) {
        throw new Error("Create the KB article before confirmation.");
      }

      workflow.confirmations.kb = {
        confirmedBy,
        confirmedAt: timestamp
      };
      workflow.history.push({ type: "kb_creation_confirmed", timestamp, confirmedBy });
      this.recordActivity("kb_creation_confirmed", { workflowId, confirmedBy });
    } else {
      throw new Error("artifact must be either 'rca' or 'kb'.");
    }

    workflow.updatedAt = timestamp;
    return this.decorateWorkflow(workflow);
  }

  resolveTicket(payload) {
    if (payload.ticket && payload.ticket.externalId) {
      const ticket = this.normalizeTicket(payload.ticket);
      this.tickets.set(this.ticketKey(ticket.source, ticket.externalId), ticket);
      return ticket;
    }

    if (payload.ticketId) {
      return this.tickets.get(String(payload.ticketId)) || this.tickets.get(this.ticketKey(payload.source, payload.ticketId)) || null;
    }

    return null;
  }

  normalizeTicket(ticket) {
    return {
      id: ticket.id || this.ticketKey(ticket.source, ticket.externalId),
      externalId: safeText(ticket.externalId),
      source: normalizeSource(ticket.source),
      sourceLabel: safeText(ticket.sourceLabel, ticket.source === "snow" ? "ServiceNow" : "Jira"),
      priority: formatPriority(ticket.priority),
      title: safeText(ticket.title, ticket.externalId),
      shortDescription: safeText(ticket.shortDescription),
      status: safeText(ticket.status, "Open"),
      assignee: safeText(ticket.assignee, "Unassigned"),
      updatedAt: ticket.updatedAt || new Date().toISOString(),
      url: ticket.url || null,
      labels: Array.isArray(ticket.labels) ? ticket.labels : []
    };
  }

  decorateWorkflow(workflow) {
    const scored = scoreWorkflow(workflow);
    return {
      ...workflow,
      ticket: this.normalizeTicket(workflow.ticket),
      qualityScore: scored.qualityScore,
      completionPercent: scored.completionPercent,
      qualityChecklist: scored.checklist,
      progressLabel: `${scored.completionPercent}% complete`,
      statusLabel: workflow.status.replace(/_/g, " ")
    };
  }

  recordActivity(type, details) {
    this.activity.unshift({
      id: `activity_${randomUUID()}`,
      type,
      details,
      timestamp: new Date().toISOString()
    });
    this.activity = this.activity.slice(0, 50);
  }
}

module.exports = { RcaWorkflowService };
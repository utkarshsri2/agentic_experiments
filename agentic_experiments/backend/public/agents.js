const refreshButton = document.getElementById("refreshButton");
const frameworkName = document.getElementById("frameworkName");
const agentName = document.getElementById("agentName");
const toolCount = document.getElementById("toolCount");
const sessionCount = document.getElementById("sessionCount");
const lastUpdated = document.getElementById("lastUpdated");
const liveAgentsContainer = document.getElementById("liveAgents");
const sessionListContainer = document.getElementById("sessionList");
const rawOutput = document.getElementById("rawOutput");

function formatTime(isoString) {
  return new Date(isoString).toLocaleString();
}

function createEmptyMessage(text) {
  const node = document.createElement("div");
  node.className = "list-item";
  node.innerHTML = `<p class="list-subtitle">${text}</p>`;
  return node;
}

function renderLiveAgents(liveAgents) {
  liveAgentsContainer.innerHTML = "";

  if (!Array.isArray(liveAgents) || liveAgents.length === 0) {
    liveAgentsContainer.appendChild(createEmptyMessage("No agents available."));
    return;
  }

  liveAgents.forEach((agent) => {
    const item = document.createElement("article");
    item.className = "list-item";
    item.innerHTML = `
      <p class="list-title">${agent.name}</p>
      <p class="list-subtitle">
        <span class="badge">${agent.state}</span>
        Recent sessions: ${agent.recentSessions}
      </p>
    `;
    liveAgentsContainer.appendChild(item);
  });
}

function renderSessions(sessions) {
  sessionListContainer.innerHTML = "";

  if (!Array.isArray(sessions) || sessions.length === 0) {
    sessionListContainer.appendChild(createEmptyMessage("No sessions yet."));
    return;
  }

  sessions.forEach((session) => {
    const item = document.createElement("article");
    item.className = "list-item";
    item.innerHTML = `
      <p class="list-title">${session.id}</p>
      <p class="list-subtitle">
        Events: ${session.eventCount} | Last event: ${session.lastEventType || "n/a"}
      </p>
      <p class="list-subtitle">Updated: ${formatTime(session.lastUpdatedAt)}</p>
    `;
    sessionListContainer.appendChild(item);
  });
}

async function refreshSnapshot() {
  try {
    const response = await fetch("/framework/live");
    if (!response.ok) {
      throw new Error(`Request failed with status ${response.status}`);
    }

    const snapshot = await response.json();
    const status = snapshot.status || {};

    frameworkName.textContent = status.framework || "-";
    agentName.textContent = status.agent || "-";
    toolCount.textContent = String(status.registeredTools || 0);
    sessionCount.textContent = String(status.sessions || 0);
    lastUpdated.textContent = `Last updated: ${formatTime(snapshot.now)}`;

    renderLiveAgents(snapshot.liveAgents || []);
    renderSessions(snapshot.sessions || []);
    rawOutput.textContent = JSON.stringify(snapshot, null, 2);
  } catch (error) {
    rawOutput.textContent = `Error: ${error.message}`;
    lastUpdated.textContent = "Last updated: failed";
  }
}

refreshButton.addEventListener("click", refreshSnapshot);

refreshSnapshot();
setInterval(refreshSnapshot, 3000);

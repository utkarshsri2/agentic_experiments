class MemoryStore {
  constructor() {
    this.sessions = new Map();
  }

  createSession(sessionId) {
    if (!this.sessions.has(sessionId)) {
      this.sessions.set(sessionId, {
        id: sessionId,
        createdAt: new Date().toISOString(),
        events: []
      });
    }

    return this.sessions.get(sessionId);
  }

  addEvent(sessionId, event) {
    const session = this.createSession(sessionId);
    const enrichedEvent = {
      ...event,
      timestamp: new Date().toISOString()
    };

    session.events.push(enrichedEvent);
    return enrichedEvent;
  }

  getSession(sessionId) {
    return this.sessions.get(sessionId) || null;
  }

  listSessions() {
    return Array.from(this.sessions.values()).map((session) => ({
      id: session.id,
      createdAt: session.createdAt,
      eventCount: session.events.length
    }));
  }

  listSessionDetails(limit = 20) {
    return Array.from(this.sessions.values())
      .map((session) => {
        const lastEvent = session.events[session.events.length - 1] || null;
        return {
          id: session.id,
          createdAt: session.createdAt,
          eventCount: session.events.length,
          lastEventType: lastEvent ? lastEvent.type : null,
          lastUpdatedAt: lastEvent ? lastEvent.timestamp : session.createdAt
        };
      })
      .sort((a, b) => new Date(b.lastUpdatedAt) - new Date(a.lastUpdatedAt))
      .slice(0, limit);
  }
}

module.exports = { MemoryStore };

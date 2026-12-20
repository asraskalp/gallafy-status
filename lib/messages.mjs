// Status messages posted from Gallafy's /ops/status page (docs/adr/0601 decision 11). The app
// serves them, public, at /api/health/status-messages in the same shape as an incident note; each run
// reads them and keeps the last good copy in state.json, so a message posted before the app
// fell over stays on the page while the app is down. Like a note, a message can make a row look
// worse than the checks found, never better, and its text is escaped, never rendered.

import { IMPACTS, STATUSES } from "./incidents.mjs";

export const MAX_MESSAGES = 50;
const MAX_TITLE = 120;
const MAX_UPDATE = 1000;
const MAX_UPDATES = 30;
const ID = /^[a-z0-9-]{1,64}$/;

/** One message from the app, checked as strictly as a note. Returns `{ incident }` or `{ error }`. */
export function readMessage(raw, componentIds) {
  if (!raw || typeof raw !== "object") return { error: "a message is not an object" };
  const { id, title, components, impact, status, started, resolved, updates } = raw;
  if (typeof id !== "string" || !ID.test(id)) return { error: "a message has no usable id" };
  const name = `message ${id}`;
  if (typeof title !== "string" || !title.trim() || title.length > MAX_TITLE) {
    return { error: `${name}: title must be 1 to ${MAX_TITLE} characters` };
  }
  if (
    !Array.isArray(components) ||
    components.length === 0 ||
    components.some((c) => !componentIds.includes(c))
  ) {
    return { error: `${name}: components must be from ${componentIds.join(", ")}` };
  }
  if (!IMPACTS.includes(impact)) {
    return { error: `${name}: impact is not one of ${IMPACTS.join(", ")}` };
  }
  if (!STATUSES.includes(status)) {
    return { error: `${name}: status is not one of ${STATUSES.join(", ")}` };
  }
  const startedMs = typeof started === "string" ? Date.parse(started) : NaN;
  if (Number.isNaN(startedMs)) return { error: `${name}: started is not a date and time` };
  let resolvedMs = null;
  if (resolved != null) {
    resolvedMs = typeof resolved === "string" ? Date.parse(resolved) : NaN;
    if (Number.isNaN(resolvedMs)) return { error: `${name}: resolved is not a date and time` };
  }
  if ((status === "resolved") !== (resolvedMs !== null)) {
    return { error: `${name}: a resolved message, and only one, has a resolved time` };
  }
  if (
    !Array.isArray(updates) ||
    updates.length > MAX_UPDATES ||
    updates.some((u) => typeof u !== "string" || u.length > MAX_UPDATE)
  ) {
    return { error: `${name}: updates must be up to ${MAX_UPDATES} lines of text` };
  }
  return {
    incident: {
      id: `app-${id}`,
      title: title.trim(),
      components: [...new Set(components)],
      impact,
      status,
      started: startedMs,
      resolved: resolvedMs,
      updates: updates.map((u) => u.replace(/\s+/g, " ").trim()).filter(Boolean),
    },
  };
}

/**
 * The route's answer, read whole or not at all: an answer that is not `{ messages: [...] }` keeps
 * the last good copy (`ok: false`). A single bad message is skipped and named; the rest show.
 */
export function readMessagesAnswer(body, componentIds, warn) {
  let json;
  try {
    json = JSON.parse(body);
  } catch {
    return { ok: false };
  }
  if (!json || !Array.isArray(json.messages) || json.messages.length > MAX_MESSAGES) {
    return { ok: false };
  }
  const incidents = [];
  for (const raw of json.messages) {
    const r = readMessage(raw, componentIds);
    if (r.error) warn(r.error);
    else incidents.push(r.incident);
  }
  return { ok: true, incidents };
}

#!/usr/bin/env node
// The Manager's status-page heartbeat step (docs/adr/0601 decision 11). Read-only: it reads the
// live page's data/status.json and the app's status messages, both public, and prints what to do.
//
//   node ops/status-page/bin/heartbeat.mjs
//
// Lines start with a fixed word so a loop can grep them:
//   OK       nothing to do
//   STALE    the page has not been checked for 20 minutes (the clock stopped)
//   POST     a row reads down or slow and no open message covers it: post one at /ops/status
//   RESOLVE? every row of an open message reads working: resolve it if it is over
//   APP      the messages route did not answer: post a note in the public repo instead
// It only advises: posting and resolving stay with the founder's /ops form or a repo note.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { readMessagesAnswer } from "../lib/messages.mjs";
import { STALE_MS } from "../lib/state.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const BAD = ["down", "degraded"];

/**
 * The advice for one moment. `status` is the page's data/status.json (its `open` list holds the
 * repo notes and /ops messages the page shows); `appAnswered` says whether the messages route
 * answered.
 */
export function assess({ status, appAnswered, nowMs, repoNotesUrl }) {
  const lines = [];
  const lastRun = status?.lastRunAt ? Date.parse(status.lastRunAt) : NaN;
  if (Number.isNaN(lastRun) || nowMs - lastRun > STALE_MS) {
    const ago = Number.isNaN(lastRun)
      ? "never"
      : `${Math.round((nowMs - lastRun) / 60_000)} min ago`;
    lines.push(`STALE    last check ${ago}: the clock stopped (ops/status-page/clock/install.sh)`);
  }
  if (!appAnswered) {
    lines.push(`APP      the messages route did not answer: post a note at ${repoNotesUrl}`);
  }
  const open = status?.open ?? [];
  // `checked` is what the probes alone found; `components` already folds the messages in.
  const checked = status?.checked ?? {};
  for (const [id, state] of Object.entries(checked)) {
    const covered = open.some((m) => m.components.includes(id) && m.impact !== "none");
    if (BAD.includes(state) && !covered) {
      lines.push(
        `POST     ${id}: the checks read ${state} and no open message covers it: /ops/status`,
      );
    }
  }
  for (const m of open) {
    const states = m.components.map((id) => checked[id]);
    if (states.every((s) => s === "operational")) {
      lines.push(`RESOLVE? "${m.title}": the checks read its rows as working`);
    }
  }
  return lines.length ? lines : ["OK       nothing to do"];
}

async function get(url) {
  try {
    const res = await fetch(url, {
      headers: { "cache-control": "no-cache" },
      signal: AbortSignal.timeout(10_000),
    });
    return res.ok ? await res.text() : null;
  } catch {
    return null;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const config = JSON.parse(readFileSync(join(ROOT, "config.json"), "utf8"));
  const ids = config.components.map((c) => c.id);
  const [statusBody, messagesBody] = await Promise.all([
    get(`${config.siteUrl}/data/status.json`),
    get(config.messagesUrl),
  ]);
  const status = (() => {
    try {
      return statusBody ? JSON.parse(statusBody) : null;
    } catch {
      return null;
    }
  })();
  const appAnswered = messagesBody ? readMessagesAnswer(messagesBody, ids, () => {}).ok : false;
  const lines = assess({
    status,
    appAnswered,
    nowMs: Date.now(),
    repoNotesUrl: "https://github.com/asraskalp/gallafy-status/new/main/incidents",
  });
  console.log(lines.join("\n"));
}

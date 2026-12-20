// The Manager's heartbeat step (decision 11): the advice it prints for each kind of moment.

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { assess } from "../bin/heartbeat.mjs";

const NOW = Date.parse("2026-12-19T06:00:00Z");
const fresh = (over = {}) => ({
  lastRunAt: new Date(NOW - 4 * 60_000).toISOString(),
  components: { console: "operational", gsp: "operational" },
  checked: { console: "operational", gsp: "operational" },
  open: [],
  ...over,
});
const run = (status, appAnswered = true) =>
  assess({ status, appAnswered, nowMs: NOW, repoNotesUrl: "REPO" });

describe("heartbeat", () => {
  it("a fresh, all-working page with no message needs nothing", () => {
    assert.deepEqual(run(fresh()), ["OK       nothing to do"]);
  });

  it("a page last checked over 20 minutes ago, or never, says the clock stopped", () => {
    assert.match(
      run(fresh({ lastRunAt: new Date(NOW - 21 * 60_000).toISOString() }))[0],
      /^STALE .*21 min ago/,
    );
    assert.match(run(null)[0], /^STALE .*never/);
  });

  it("a row the checks find down with no message covering it asks for one", () => {
    const lines = run(fresh({ checked: { console: "down", gsp: "operational" } }));
    assert.deepEqual(lines, [
      "POST     console: the checks read down and no open message covers it: /ops/status",
    ]);
  });

  it("a message that declares the row covers it; a note-only message does not", () => {
    const msg = {
      title: "Slow",
      components: ["console"],
      impact: "degraded",
      status: "identified",
    };
    const checked = { console: "degraded", gsp: "operational" };
    assert.deepEqual(run(fresh({ checked, open: [msg] })), ["OK       nothing to do"]);
    const lines = run(fresh({ checked, open: [{ ...msg, impact: "none" }] }));
    assert.match(lines[0], /^POST {5}console/);
  });

  it("an open message whose rows the checks read as working may be resolved", () => {
    const msg = {
      title: "Slow",
      components: ["console"],
      impact: "degraded",
      status: "monitoring",
    };
    // The page's own state for the row reads degraded because of the message; the checks do not.
    const lines = run(
      fresh({ components: { console: "degraded", gsp: "operational" }, open: [msg] }),
    );
    assert.deepEqual(lines, ['RESOLVE? "Slow": the checks read its rows as working']);
  });

  it("a messages route that did not answer points at the repo notes", () => {
    assert.deepEqual(run(fresh(), false), [
      "APP      the messages route did not answer: post a note at REPO",
    ]);
  });
});

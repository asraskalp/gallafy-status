// The status page's clock (dispatcher/worker.mjs): one workflow_dispatch per
// cron tick, a narrow request, and a loud failure.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import worker, { USER_AGENT, WORKFLOW, dispatch } from "../dispatcher/worker.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENV = { REPO: "asraskalp/gallafy-status", GH_DISPATCH_TOKEN: "test-token" };

function recorder(status = 204) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return new globalThis.Response(null, { status });
  };
  return { calls, fetchImpl };
}

describe("dispatcher", () => {
  it("asks GitHub to run status.yml on main, and nothing else", async () => {
    const { calls, fetchImpl } = recorder();
    await dispatch(ENV, fetchImpl);
    assert.equal(calls.length, 1);
    const [{ url, init }] = calls;
    assert.equal(
      url,
      "https://api.github.com/repos/asraskalp/gallafy-status/actions/workflows/status.yml/dispatches",
    );
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body), { ref: "main" });
    assert.equal(init.headers.authorization, "Bearer test-token");
    assert.equal(init.headers["user-agent"], USER_AGENT);
  });

  it("throws on any answer but 204, without the answer's body", async () => {
    for (const status of [401, 403, 404, 422, 500]) {
      const { fetchImpl } = recorder(status);
      await assert.rejects(
        dispatch(ENV, fetchImpl),
        new RegExp(`^Error: GitHub answered ${status}$`),
      );
    }
  });

  it("refuses to call without a token or with a malformed repo", async () => {
    const { calls, fetchImpl } = recorder();
    await assert.rejects(dispatch({ ...ENV, GH_DISPATCH_TOKEN: "" }, fetchImpl), /not set/);
    await assert.rejects(dispatch({ ...ENV, REPO: "a/b/../c" }, fetchImpl), /owner\/name/);
    assert.equal(calls.length, 0);
  });

  it("the cron tick waits for the dispatch", async () => {
    const waited = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = recorder().fetchImpl;
    try {
      await worker.scheduled({}, ENV, { waitUntil: (p) => waited.push(p) });
      assert.equal(waited.length, 1);
      await waited[0];
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("the worker serves no page", async () => {
    assert.equal((await worker.fetch()).status, 404);
  });

  it("wrangler.toml: every 5 minutes, the status repo, and no secret in the file", () => {
    const toml = readFileSync(join(ROOT, "dispatcher", "wrangler.toml"), "utf8");
    assert.match(toml, /^crons = \["\*\/5 \* \* \* \*"\]$/m);
    assert.match(toml, /^REPO = "asraskalp\/gallafy-status"$/m);
    assert.doesNotMatch(toml, /^\s*GH_DISPATCH_TOKEN\s*=/m);
    const wf = readFileSync(join(ROOT, ".github", "workflows", "status.yml"), "utf8");
    assert.equal(WORKFLOW, "status.yml");
    assert.match(wf, /^\s+workflow_dispatch:\s*$/m);
  });
});

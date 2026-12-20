// The status page's clock (docs/adr/0601 decision 9, ROW 2850). GitHub's own
// schedule started the status workflow only every 4 to 12 hours, so the page
// read "not checked" most of the time. This Cloudflare Worker's cron trigger
// asks GitHub to run it every 5 minutes instead. It checks nothing itself:
// the probes, the rules and the page stay where ADR 0601 put them.
//
// It holds one secret, GH_DISPATCH_TOKEN: a fine-grained token that can only
// start workflows in the public status repository. It is a Worker secret,
// set in Cloudflare's dashboard, and never written to this or any repository.

export const WORKFLOW = "status.yml";
export const USER_AGENT = "GallafyStatusDispatcher/1 (+https://status.gallafy.com)";

/**
 * One `workflow_dispatch` on `env.REPO`'s main branch. GitHub answers 204
 * when the run is queued; anything else throws, so the failure shows in the
 * Worker's own log (and the page turns "not checked" 20 minutes later).
 */
export async function dispatch(env, fetchImpl = fetch) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(env.REPO ?? "")) throw new Error("REPO is not owner/name");
  if (!env.GH_DISPATCH_TOKEN) throw new Error("GH_DISPATCH_TOKEN is not set");
  const res = await fetchImpl(
    `https://api.github.com/repos/${env.REPO}/actions/workflows/${WORKFLOW}/dispatches`,
    {
      method: "POST",
      headers: {
        accept: "application/vnd.github+json",
        authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
        "content-type": "application/json",
        "user-agent": USER_AGENT,
        "x-github-api-version": "2022-11-28",
      },
      body: JSON.stringify({ ref: "main" }),
    },
  );
  // Never the body: an error answer can echo request details.
  if (res.status !== 204) throw new Error(`GitHub answered ${res.status}`);
}

export default {
  async scheduled(_event, env, ctx) {
    ctx.waitUntil(dispatch(env));
  },
  // No page here: anyone who finds the worker's URL learns only where to look.
  async fetch() {
    return new globalThis.Response(
      "Gallafy status clock. The page is https://status.gallafy.com\n",
      {
        status: 404,
        headers: { "content-type": "text/plain; charset=utf-8" },
      },
    );
  },
};

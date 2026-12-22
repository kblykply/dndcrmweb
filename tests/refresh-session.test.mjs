import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const { outputText } = ts.transpileModule(
  readFileSync(new URL("../src/lib/authedFetch.ts", import.meta.url), "utf8"),
  {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}},
);
function setup(fetch) {
  const state = { access: "initial", refresh: "session", version: 1 };
  const auth = {
    getAuthSessionVersion: () => state.version,
    getRefreshToken: () => state.refresh,
    getAccessToken: () => state.access,
    setAccessToken: value => { state.access = value; },
    authedHeaders: () => ({ Authorization: "Bearer " + state.access }),
    getUser: () => ({ id: "user", role: "SALES" }),
  };
  const api = {};
  new Function("exports", "require", "fetch", outputText)(
    api, name => name === "./auth" ? auth : { API: "https://example.invalid" }, fetch,
  );
  return { state, api };
}

test("concurrent requests share one refresh within the same session", async () => {
  let calls = 0;
  const {api} = setup(async (url, init) => {
    if (url.endsWith("/auth/refresh")) {
      calls++;
      return Response.json({ accessToken: "renewed" });
    }
    if (init.headers.Authorization === "Bearer renewed") return Response.json({ ok: true });
    return new Response(null, {status: 401});
  });
  const results = await Promise.all(Array.from({length: 12}, () => api.authedFetch("/test")));
  assert.equal(calls, 1);
  assert.equal(results.filter(item => item.ok).length, 12);
});

test("a late response cannot replay an earlier request under a different login", async () => {
  let complete, calls = 0;
  const {state, api} = setup(() => {
    calls++;
    return new Promise(resolve => { complete = resolve; });
  });
  const pending = api.authedFetch("/test", {method: "POST"});
  state.refresh = "second-user";
  complete(new Response(null, {status:401}));
  await assert.rejects(pending, /Session changed/);
  assert.equal(calls, 1);
});

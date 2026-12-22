import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

const source = readFileSync(new URL("../src/lib/logout.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
for (const status of [204, 401, 503]) {
  test("logout clears the local session and handles server response " + status, async () => {
    const events = [], api = {};
    const auth = { getRefreshToken: () => "fixture", clearSession: () => events.push("clear") };
    const browser = { location: { replace: (url) => events.push(url) }, alert: () => events.push("alert") };
    const send = async (url, init) => {
      events.push([url, init.method, JSON.parse(init.body).refreshToken]);
      return { status, ok: status === 204 };
    };
    new Function("exports", "require", "window", "fetch", outputText)(
      api, name => name === "./api" ? { API: "https://example.invalid" } : auth, browser, send,
    );
    await api.logout();
    assert.deepEqual(events, [
      "clear", ["https://example.invalid/auth/logout", "POST", "fixture"],
      ...(status === 503 ? ["alert"] : []), "/",
    ]);
  });
}

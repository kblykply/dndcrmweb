/* Isolated preview: all API calls are simulated. */
const assert = require("node:assert/strict");
const { chromium, expect } = require(
  process.env.PLAYWRIGHT_MODULE || "playwright",
);
const origin = new URL(process.env.FRONTEND_URL || "http://127.0.0.1:43126")
  .origin;

(async () => {
  const browser = await chromium.launch({
    executablePath:
      process.env.CHROME_PATH ||
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    headless: true,
  });

  try {
    for (const salesModeEnabled of [true, false]) {
      const context = await browser.newContext({ serviceWorkers: "block" });
      let activeRole = "CALLCENTER";
      let workspaceReads = 0;
      const refreshModes = [];
      const baseAccount = {
        id: "test-callcenter",
        name: "Work Mode Test",
        email: "work-mode@example.test",
        salesModeEnabled,
      };
      await context.addInitScript(
        ({ account, origin }) => {
          if (location.origin !== origin || localStorage.getItem("user"))
            return;
          localStorage.setItem(
            "user",
            JSON.stringify({ ...account, role: "CALLCENTER" }),
          );
          localStorage.setItem("accessToken", "test-callcenter-token");
          localStorage.setItem("refreshToken", "test-refresh");
          localStorage.setItem("crm-locale", "tr");
        },
        { account: baseAccount, origin },
      );
      await context.routeWebSocket("**/*", (socket) => socket.close());
      await context.route("**/*", async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.origin === origin) return route.continue();
        const headers = {
          "access-control-allow-origin": origin,
          "access-control-allow-headers": "authorization,content-type",
          "access-control-allow-methods": "GET,POST,OPTIONS",
        };
        if (request.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        let data = [];
        let status = 200;
        if (url.pathname === "/auth/me") {
          data = { ...baseAccount, role: activeRole };
        } else if (url.pathname === "/auth/refresh") {
          const payload = request.postDataJSON();
          assert.equal(payload.refreshToken, "test-refresh");
          refreshModes.push(payload.workMode);
          activeRole =
            salesModeEnabled && payload.workMode === "SALES"
              ? "SALES"
              : "CALLCENTER";
          data = {
            accessToken: `test-${activeRole}-${refreshModes.length}`,
            user: { ...baseAccount, role: activeRole },
          };
        } else if (url.pathname === "/leads") {
          data = { items: [], total: 0, totalPages: 1 };
        } else if (url.pathname === "/customers/my-workspace") {
          workspaceReads++;
          status = workspaceReads === 1 ? 401 : 200;
          assert.equal(
            request.headers().authorization,
            `Bearer test-SALES-${workspaceReads}`,
          );
          data = { customers: [], presentations: [] };
        } else if (url.pathname === "/agencies") {
          data = { items: [] };
        } else if (url.pathname === "/notifications/unread-count") {
          data = { unread: 0 };
        } else {
          assert.equal(request.method(), "GET");
        }
        return route.fulfill({
          status,
          headers,
          contentType: "application/json",
          body: JSON.stringify(data),
        });
      });

      const page = await context.newPage();
      await page.goto(origin + "/leads");
      const menu = page.getByRole("button", { name: "Profil", exact: true });
      await menu.click();
      const toSales = page.getByRole("button", {
        name: "Satış moduna geç",
        exact: true,
      });
      if (!salesModeEnabled) {
        await expect(toSales).toHaveCount(0);
        assert.deepEqual(refreshModes, []);
        await context.close();
        continue;
      }
      await toSales.click();
      await page.waitForURL(origin + "/profile");
      await expect.poll(() => workspaceReads).toBe(2);
      assert.deepEqual(refreshModes, ["SALES", "SALES"]);
      await menu.click();
      await page
        .getByRole("button", { name: "Çağrı merkezine geç", exact: true })
        .click();
      await page.waitForURL(origin + "/leads");
      assert.deepEqual(refreshModes, ["SALES", "SALES", "CALLCENTER"]);
      assert.equal(
        await page.evaluate(
          () => JSON.parse(localStorage.getItem("user")).role,
        ),
        "CALLCENTER",
      );
      await context.close();
    }
    console.log(
      "PASS: sales mode is opt-in, survives a token refresh and switches back to call center.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

// Synthetic API only. Build the adjacent CRM API before running this Playwright test.
const fs = require("fs"),
  assert = require("node:assert/strict"),
  { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const origin = new URL(process.env.FRONTEND_URL || "http://localhost:3000")
  .origin;
assert(["localhost", "127.0.0.1"].includes(new URL(origin).hostname));
const fixture = new Function(
  "require",
  "process",
  fs
    .readFileSync(
      require("node:path").join(__dirname, "payment-tracking.browser.cjs"),
      "utf8",
    )
    .split("async function main()")[0] + "\nreturn {source};",
)(require, process);
const {
  paymentList,
  parsePaymentQuery,
} = require("../../api/dist/src/payment-tracking/payment-tracking.service.js");
const {
  groupUnplannedAccounts,
  filterUnplannedAccounts,
} = require("../../api/dist/src/payment-tracking/unplanned-accounts.js");
const row = {
  customerName: "Işık Test - NEO-94",
  customerCode: "TEST1",
  kind: "bank",
  currency: "GBP",
  amount: 200,
  date: "2026-10-12",
};
const cards = groupUnplannedAccounts(
  [
    row,
    { ...row, amount: 350, kind: "cash" },
    { customerCode: "TEST2", customerName: "Test - NEO-95", kind: null },
  ],
  [],
);
(async () => {
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_EXECUTABLE,
  });
  try {
    for (const role of ["ADMIN", "ACCOUNTING", "SALES"]) {
      const sales = role !== "ACCOUNTING",
        user = { role, id: "test-" + role, name: "Synthetic" };
      const context = await browser.newContext({
        viewport: { width: role === "SALES" ? 390 : 1440, height: 900 },
        serviceWorkers: "block",
      });
      await context.addInitScript((u) => {
        localStorage.setItem("user", JSON.stringify(u));
        localStorage.setItem("accessToken", "synthetic");
        localStorage.setItem("crm-locale", "tr");
      }, user);
      await context.routeWebSocket("**/*", (s) =>
        new URL(s.url()).host === new URL(origin).host
          ? s.connectToServer()
          : s.close(),
      );
      const errors = [];
      let saved = false,
        matched = false;
      await context.route("**/*", async (route) => {
        const req = route.request(),
          url = new URL(req.url());
        if (
          url.origin === origin &&
          req.method() === "GET" &&
          !url.pathname.startsWith("/api/")
        )
          return route.continue();
        if (url.hostname !== "localhost" && url.hostname !== "127.0.0.1")
          return route.abort();
        const headers = {
          "access-control-allow-origin": origin,
          "access-control-allow-headers": "*",
          "access-control-allow-methods": "GET,PUT,OPTIONS",
        };
        if (req.method() === "OPTIONS")
          return route.fulfill({ status: 204, headers });
        const p = url.pathname;
        let data = {};
        if (p === "/auth/me") data = user;
        else if (p.startsWith("/notifications"))
          data = p.endsWith("unread-count") ? { unread: 0 } : [];
        else if (p === (sales ? "/sales-ledger" : "/payment-tracking")) {
          const raw = Object.fromEntries(url.searchParams);
          const parsed = parsePaymentQuery(raw);
          const snapshot = { ...fixture.source, cases: [], recordCount: 0 };
          data = paymentList(snapshot, [], user, raw);
          data.assignees = [];
          data.canAssignFollowup = role === "ADMIN";
          data.followupAssignees = [
            { id: "rep", name: "Synthetic Rep", role: "SALES" },
          ];
          data.unplannedAccounts = filterUnplannedAccounts(cards, parsed).map(
            (c) => ({
              ...c,
              followupAssignment: {
                userId: saved ? "rep" : null,
                userName: saved ? "Synthetic Rep" : null,
                version: saved ? 1 : 0,
              },
            }),
          );
          assert.equal(parsed.projectGroup, "NEOCITY");
          matched = data.unplannedAccounts.length === 1;
        } else if (
          p === "/sales-ledger/" + cards[0].key + "/followup-assignment" &&
          req.method() === "PUT" &&
          role === "ADMIN"
        ) {
          assert.deepEqual(req.postDataJSON(), {
            userId: "rep",
            expectedVersion: 0,
          });
          saved = true;
          data = { item: cards[0] };
        } else if (req.method() !== "GET") return route.abort();
        return route.fulfill({ status: 200, headers, json: data });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(11000);
      page.on("pageerror", (e) => errors.push(e));
      await page.goto(
        origin +
          (sales ? "/my-customer-accounts" : "/finance/payment-tracking") +
          "?projectGroup=NEOCITY&q=isik",
        { waitUntil: "domcontentloaded", timeout: 35000 },
      );
      const panel = page
        .locator("details")
        .filter({
          has: page.locator("summary").filter({
            hasText:
              /Ödeme planı olmayan cariler|Accounts without a payment plan/,
          }),
        })
        .first();
      await panel
        .getByText("Işık Test - NEO-94", { exact: true })
        .first()
        .waitFor();
      assert(matched);
      await panel.getByText(/350[.,]00 GBP/).waitFor();
      await panel.getByText(/200[.,]00 GBP/).waitFor();
      if (role === "ADMIN") {
        await panel.locator("button").first().click();
        await page.locator("dialog[open] select").selectOption("rep");
        await page.locator("dialog[open] button[type=submit]").click();
        await panel
          .locator("button")
          .filter({ hasText: "Synthetic Rep" })
          .waitFor();
        assert(saved);
      } else assert.equal(await panel.locator("button").count(), 0);
      assert.deepEqual(errors, []);
      console.log("PASS", role);
      await context.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message.slice(0, 270));
  process.exitCode = 1;
});

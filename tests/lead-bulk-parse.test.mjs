import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function load(path) {
  const output = ts.transpileModule(
    readFileSync(new URL(path, import.meta.url), "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  const exports = {};
  new Function("exports", output)(exports);
  return exports;
}

const { parseBulkText, rowsFromMatrix, splitDelimited, matrixToTsv } = load(
  "../src/app/(app)/leads/_lib/bulkParse.ts",
);
const tr = load("../src/i18n/tr.ts").default;
const en = load("../src/i18n/en.ts").default;

test("reads an Excel paste with a Turkish header in any column order", () => {
  const rows = parseBulkText(
    "Telefon\tAd Soyad\tNot\n+90 533 111 22 33\tAyşe Yılmaz\t2+1 sordu\n\n0533 444 55 66\tMehmet Kaya\t\n",
  );
  assert.deepEqual(rows, [
    { fullName: "Ayşe Yılmaz", phone: "+90 533 111 22 33", email: "", notes: "2+1 sordu" },
    { fullName: "Mehmet Kaya", phone: "0533 444 55 66", email: "", notes: "" },
  ]);
});

test("uses Ad Soyad, Telefon, E-posta, Not order when there is no header", () => {
  assert.deepEqual(parseBulkText("Ali Veli;05330000000;ali@example.test;Not 1"), [
    { fullName: "Ali Veli", phone: "05330000000", email: "ali@example.test", notes: "Not 1" },
  ]);
});

test("joins separate first and last name columns", () => {
  assert.deepEqual(
    rowsFromMatrix([
      ["Adı", "Soyadı", "GSM", "E-mail"],
      ["Zeynep", "Demir", "+44 7700 900123", "z@example.test"],
    ]),
    [{ fullName: "Zeynep Demir", phone: "+44 7700 900123", email: "z@example.test", notes: "" }],
  );
});

test("keeps quoted commas and escaped quotes in CSV cells", () => {
  assert.deepEqual(splitDelimited('"Yılmaz, Ayşe",0533,"dedi ki ""2+1"""', ","), [
    ["Yılmaz, Ayşe", "0533", 'dedi ki "2+1"'],
  ]);
});

test("worksheet cells become editable tab-separated text", () => {
  assert.equal(
    matrixToTsv([
      ["Ad Soyad", "Telefon"],
      ["Ayşe\nYılmaz", "0533"],
      ["", ""],
    ]),
    "Ad Soyad\tTelefon\nAyşe Yılmaz\t0533",
  );
});

test("every bulk entry text exists in Turkish and English", () => {
  const keys = (obj, prefix = "") =>
    Object.entries(obj).flatMap(([key, value]) =>
      typeof value === "object" ? keys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
    );
  assert.deepEqual(keys(tr.leads.bulk).sort(), keys(en.leads.bulk).sort());
  assert.deepEqual(keys(tr.agencyDetail.leads).sort(), keys(en.agencyDetail.leads).sort());
  for (const status of ["READY", "CREATED", "INVALID", "DUPLICATE_IN_BATCH", "EXISTING"])
    assert.ok(tr.leads.bulk.status[status] && en.leads.bulk.status[status], status);
});

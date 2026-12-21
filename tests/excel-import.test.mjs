import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { Workbook } = require("exceljs");
const source = readFileSync("src/lib/excel-import.ts", "utf8");
const { outputText } = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  },
});

for (const kind of ["customers", "leads"]) {
  for (const locale of ["tr", "en"]) {
    test(`${kind} ${locale} templates round-trip with Turkish names and text phone numbers`, async () => {
      const api = {};
      let template;
      const url = { createObjectURL(blob) { template = blob; return "blob:example"; } };
      const document = { createElement: () => ({ click() {} }) };
      new Function("exports", "require", "document", "window", "URL", outputText)(
        api, require, document, { setTimeout() {} }, url,
      );
      await api.downloadExcelImportTemplate(kind, locale);
      const book = new Workbook();
      await book.xlsx.load(await template.arrayBuffer());
      assert.equal(book.worksheets.length, 2);
      const fields = ["Örnek Çalışma", "+900000000000", "example@example.test"];
      book.worksheets[0].addRow(fields);
      const file = new File([await book.xlsx.writeBuffer()], "example.xlsx");
      const rows = await api.readExcelImportFile(file, kind, locale);
      assert.deepEqual(rows, [
        { row: 2, fullName: fields[0], phone: fields[1], email: fields[2] },
      ]);
    });
  }
}

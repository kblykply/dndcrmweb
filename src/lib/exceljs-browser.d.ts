// The browser bundle exposes the in-memory workbook without Node stream readers.
declare module "exceljs/dist/exceljs.min.js" {
  const ExcelJS: Pick<typeof import("exceljs"), "Workbook">;
  export default ExcelJS;
}

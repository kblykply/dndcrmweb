import type { Cell } from "exceljs";

export type ExcelImportKind = "customers" | "leads";
export type ExcelImportLocale = "tr" | "en";
type Field = "fullName" | "phone" | "email" | "source" | "notes" | "companyName" | "city" | "country" | "type";
export type ExcelImportRow = { row: number } & Partial<Record<Field, string>>;

export const excelImportMaxRows = 200;
export const excelImportMaxMB = 3;

const fieldNames: Record<Field, Record<ExcelImportLocale, string>> = {
  fullName: { tr: "Ad Soyad", en: "Full Name" },
  phone: { tr: "Telefon", en: "Phone" },
  email: { tr: "E-posta", en: "Email" },
  source: { tr: "Kaynak", en: "Source" },
  notes: { tr: "Not", en: "Notes" },
  companyName: { tr: "Şirket", en: "Company" },
  city: { tr: "Şehir", en: "City" },
  country: { tr: "Ülke", en: "Country" },
  type: { tr: "Müşteri Türü", en: "Customer Type" },
};
const leadFields: Field[] = ["fullName", "phone", "email", "source", "notes"];
const customerFields: Field[] = [
  "fullName", "phone", "email", "companyName", "city", "country", "type", "source", "notes",
];
const sheetNames = {
  customers: { tr: "Müşteriler", en: "Customers" },
  leads: { tr: "Leadler", en: "Leads" },
};

export function excelFieldName(field: string | undefined, locale: ExcelImportLocale) {
  return fieldNames[field as Field]?.[locale] ?? "";
}

function fieldsFor(kind: ExcelImportKind) {
  return kind === "customers" ? customerFields : leadFields;
}

function requiredField(kind: ExcelImportKind, field: Field) {
  return field === "fullName" || (kind === "leads" && field === "phone");
}

export async function downloadExcelImportTemplate(kind: ExcelImportKind, locale: ExcelImportLocale) {
  const { default: ExcelJS } = await import("exceljs/dist/exceljs.min.js");
  const book = new ExcelJS.Workbook();
  const fields = fieldsFor(kind);
  const sheet = book.addWorksheet(sheetNames[kind][locale], { views: [{ state: "frozen", ySplit: 1 }] });
  sheet.columns = fields.map((field) => ({
    header: fieldNames[field][locale] + (requiredField(kind, field) ? " *" : ""),
    width: field === "notes" ? 42 : 24,
    style: { numFmt: "@" },
  }));
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF176B73" } };
  sheet.getRow(1).height = 22;
  const guide = book.addWorksheet(locale === "tr" ? "Kullanım" : "Instructions");
  guide.getColumn(1).width = 100;
  guide.addRows(locale === "tr" ? [
    ["* işaretli sütunlar zorunludur."],
    ["Kayıtları ilk sekmede 2. satırdan başlayarak girin. Başlıkları ve sekme adını koruyun."],
    ["Telefonu metin olarak girin. Ülke kodu için + kullanabilirsiniz."],
    ["Bir dosyada en fazla 200 kayıt aktarılabilir."],
  ] : [
    ["Columns marked * are required."],
    ["Enter records starting at row 2 on the first sheet. Keep the headers and sheet name."],
    ["Enter phone numbers as text. You can use + for the country code."],
    ["A file can contain up to 200 records."],
  ]);
  if (kind === "customers") {
    guide.addRow([locale === "tr"
      ? "Müşteri Türü sütununa Potansiyel veya Mevcut yazın. Boş bırakılırsa Potansiyel seçilir."
      : "Enter Potential or Existing in Customer Type. A blank value defaults to Potential."]);
  }

  const buffer = await book.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = locale === "tr"
    ? (kind === "customers" ? "musteri-sablonu.xlsx" : "lead-sablonu.xlsx")
    : (kind === "customers" ? "customer-template.xlsx" : "lead-template.xlsx");
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function headerKey(text: string) {
  return text.trim().replace(/\s*\*$/, "").replaceAll("İ", "I").toLowerCase();
}

function readCell(cell: Cell, locale: ExcelImportLocale) {
  if (cell.value === null) return "";
  const value = cell.value;
  if (typeof value === "string" || (typeof value === "number" && Number.isSafeInteger(value))) {
    return String(value).trim();
  }
  if (typeof value === "object" && "richText" in value) return cell.text.trim();
  if (typeof value === "object" && "hyperlink" in value) return cell.text.trim();
  throw new Error(locale === "tr"
    ? `${cell.address} hücresine metin veya tam sayı girin.`
    : `Enter text or a whole number in cell ${cell.address}.`);
}

export async function readExcelImportFile(file: File, kind: ExcelImportKind, locale: ExcelImportLocale) {
  const tr = locale === "tr";
  if (!/\.xlsx$/i.test(file.name) || file.size > excelImportMaxMB * 1024 * 1024) {
    throw new Error(tr ? "En fazla 3 MB boyutunda bir .xlsx dosyası seçin." : "Choose an .xlsx file up to 3 MB.");
  }
  const { default: ExcelJS } = await import("exceljs/dist/exceljs.min.js");
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new Error(tr ? "Excel dosyası okunamadı." : "The Excel file could not be read.");
  }
  const sheet = book.getWorksheet(sheetNames[kind].tr) ?? book.getWorksheet(sheetNames[kind].en);
  if (!sheet) throw new Error(tr ? "Bu sayfa için indirilen Excel şablonunu kullanın." : "Use the Excel template downloaded from this page.");
  const fields = fieldsFor(kind);
  const columns = new Map<Field, number>();
  sheet.getRow(1).eachCell((cell, column) => {
    const key = headerKey(cell.text);
    const field = fields.find((item) =>
      key === headerKey(fieldNames[item].tr) || key === headerKey(fieldNames[item].en));
    if (!field || columns.has(field)) {
      throw new Error(tr ? `Başlığı kontrol edin (${cell.address}).` : `Check the column header in ${cell.address}.`);
    }
    columns.set(field, column);
  });
  for (const field of fields.filter((item) => requiredField(kind, item))) {
    if (!columns.has(field)) {
      throw new Error(tr ? `${fieldNames[field].tr} sütunu eksik.` : `The worksheet is missing the ${fieldNames[field].en} column.`);
    }
  }
  const result: ExcelImportRow[] = [];
  sheet.eachRow((sheetRow, rowNumber) => {
    if (rowNumber === 1) return;
    const row: ExcelImportRow = { row: rowNumber };
    for (const [field, column] of columns) {
      const value = readCell(sheetRow.getCell(column), locale);
      if (value) row[field] = value;
    }
    if (Object.keys(row).length > 1) result.push(row);
    if (result.length > excelImportMaxRows) {
      throw new Error(tr ? "Bir dosyada en fazla 200 kayıt aktarılabilir." : "A file can contain up to 200 records.");
    }
  });
  if (!result.length) throw new Error(tr ? "Dosyada aktarılacak satır yok." : "There are no rows to import.");
  return result;
}

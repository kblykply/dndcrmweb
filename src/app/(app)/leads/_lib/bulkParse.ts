// Turns a pasted Excel range, a CSV file or a worksheet into lead rows.
// The API validates and de-duplicates again; this only maps columns.

export type BulkDraftRow = {
  fullName: string;
  phone: string;
  email: string;
  notes: string;
};

type Field = "fullName" | "firstName" | "lastName" | "phone" | "email" | "notes";

const HEADER_ALIASES: Record<Field, string[]> = {
  fullName: [
    "ad soyad",
    "adı soyadı",
    "adi soyadi",
    "ad soyadı",
    "isim soyisim",
    "isim",
    "müşteri",
    "musteri",
    "müşteri adı",
    "kişi",
    "full name",
    "fullname",
    "name",
    "customer",
  ],
  firstName: ["ad", "adı", "adi", "first name", "firstname"],
  lastName: ["soyad", "soyadı", "soyadi", "soyisim", "last name", "lastname", "surname"],
  phone: [
    "telefon",
    "telefon no",
    "telefon numarası",
    "tel",
    "tel no",
    "cep",
    "cep telefonu",
    "gsm",
    "phone",
    "phone number",
    "mobile",
  ],
  email: ["e-posta", "eposta", "e posta", "email", "e-mail", "mail"],
  notes: ["not", "notlar", "açıklama", "aciklama", "note", "notes", "comment", "yorum"],
};

function normalizeHeader(value: string) {
  return value
    .toLocaleLowerCase("tr-TR")
    .replace(/[._:*()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function headerField(value: string): Field | null {
  const header = normalizeHeader(value);
  if (!header) return null;
  for (const field of Object.keys(HEADER_ALIASES) as Field[]) {
    if (HEADER_ALIASES[field].includes(header)) return field;
  }
  return null;
}

function detectDelimiter(text: string) {
  const sample = text.split(/\r?\n/).slice(0, 5).join("\n");
  if (sample.includes("\t")) return "\t";
  if (sample.includes(";")) return ";";
  return ",";
}

/** Small CSV/TSV reader that understands quoted cells ("Yılmaz, Ayşe"). */
export function splitDelimited(text: string, delimiter = detectDelimiter(text)) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"' && cell.trim() === "") {
      quoted = true;
      cell = "";
    } else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);

  return rows;
}

export function rowsFromMatrix(matrix: string[][]): BulkDraftRow[] {
  const cleaned = matrix
    .map((cells) => cells.map((cell) => String(cell ?? "").trim()))
    .filter((cells) => cells.some(Boolean));
  if (cleaned.length === 0) return [];

  const headerFields = cleaned[0].map(headerField);
  const hasHeader = headerFields.some(Boolean);
  const columns = new Map<Field, number>();

  if (hasHeader) {
    headerFields.forEach((field, index) => {
      if (field && !columns.has(field)) columns.set(field, index);
    });
  } else {
    // Without a header: Ad Soyad, Telefon, E-posta, Not.
    columns.set("fullName", 0);
    columns.set("phone", 1);
    columns.set("email", 2);
    columns.set("notes", 3);
  }

  const pick = (cells: string[], field: Field) => {
    const index = columns.get(field);
    return index === undefined ? "" : cells[index] ?? "";
  };

  return (hasHeader ? cleaned.slice(1) : cleaned).map((cells) => {
    const fullName =
      pick(cells, "fullName") ||
      [pick(cells, "firstName"), pick(cells, "lastName")].filter(Boolean).join(" ");
    return {
      fullName: fullName.replace(/\s+/g, " ").trim(),
      phone: pick(cells, "phone"),
      email: pick(cells, "email"),
      notes: pick(cells, "notes"),
    };
  });
}

export function parseBulkText(text: string): BulkDraftRow[] {
  if (!text.trim()) return [];
  return rowsFromMatrix(splitDelimited(text));
}

/** Tab-separated text, so a selected file can be shown and edited in the paste box. */
export function matrixToTsv(matrix: string[][]) {
  return matrix
    .map((cells) =>
      cells.map((cell) => String(cell ?? "").replace(/[\t\r\n]+/g, " ").trim()).join("\t"),
    )
    .filter((line) => line.replace(/\t/g, "").trim())
    .join("\n");
}

export const BULK_TEMPLATE_HEADERS = ["Ad Soyad", "Telefon", "E-posta", "Not"];

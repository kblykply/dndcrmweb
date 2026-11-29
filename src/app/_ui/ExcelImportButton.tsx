"use client";

import { useId, useRef, useState } from "react";
import { authedFetch } from "@/lib/authedFetch";
import {
  downloadExcelImportTemplate,
  excelFieldName,
  readExcelImportFile,
  type ExcelImportKind,
  type ExcelImportLocale,
  type ExcelImportRow,
} from "@/lib/excel-import";
import styles from "./ExcelImportButton.module.css";

type Option = { id: string; name: string };
type ImportIssue = { row: number; code: string; field?: string };
type ImportResult = { total: number; ready: number; created: number; issues: ImportIssue[] };
type Props = {
  kind: ExcelImportKind;
  locale: ExcelImportLocale;
  agencies?: Option[];
  owners?: Option[];
  ownerLabel?: string;
  onImported: () => void;
};

function issueText(issue: ImportIssue, locale: ExcelImportLocale) {
  const field = excelFieldName(issue.field, locale);
  const messages: Record<string, [string, string]> = {
    REQUIRED: [`${field} zorunludur.`, `${field} is required.`],
    INVALID: [`${field} değerini kontrol edin.`, `Check the ${field} value.`],
    TOO_LONG: [`${field} çok uzun.`, `${field} is too long.`],
    DUPLICATE_FILE: ["Dosyada yinelenen kayıt.", "Duplicate in the file."],
    DUPLICATE_CRM: ["CRM’de mevcut kayıtla eşleşiyor.", "Matches an existing record in the CRM."],
  };
  return messages[issue.code]?.[locale === "tr" ? 0 : 1] ?? issue.code;
}

function errorMessage(error: unknown, fallback: string) {
  if (!(error instanceof Error)) return fallback;
  try {
    const payload = JSON.parse(error.message);
    return typeof payload.message === "string" ? payload.message : fallback;
  } catch {
    return error.message || fallback;
  }
}

export default function ExcelImportButton({
  kind, locale, agencies, owners, ownerLabel, onImported,
}: Props) {
  const tr = locale === "tr";
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<ExcelImportRow[]>([]);
  const [agencyId, setAgencyId] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [preview, setPreview] = useState<ImportResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  function reset() {
    setRows([]);
    setAgencyId("");
    setOwnerId("");
    setPreview(null);
    setResult(null);
    setError("");
    if (fileInput.current) fileInput.current.value = "";
  }

  async function download() {
    setError("");
    setBusy(true);
    try {
      await downloadExcelImportTemplate(kind, locale);
    } catch {
      setError(tr ? "Şablon indirilemedi." : "The template could not be downloaded.");
    } finally {
      setBusy(false);
    }
  }

  async function read(file?: File) {
    setRows([]);
    setPreview(null);
    setResult(null);
    setError("");
    if (!file) return;
    setBusy(true);
    try {
      setRows(await readExcelImportFile(file, kind, locale));
    } catch (caught) {
      setError(errorMessage(caught, tr ? "Dosya okunamadı." : "The file could not be read."));
    } finally {
      setBusy(false);
    }
  }

  async function request(mode: "preview" | "import") {
    setError("");
    setBusy(true);
    try {
      const response: ImportResult = await authedFetch(`/${kind}/import`, {
        method: "POST",
        body: JSON.stringify({ mode, rows, agencyId: agencyId || undefined, ownerId: ownerId || undefined }),
      });
      if (mode === "preview") setPreview(response);
      else {
        setResult(response);
        if (response.created) onImported();
      }
    } catch (caught) {
      setError(errorMessage(caught, tr ? "Excel aktarımı tamamlanamadı." : "The Excel import could not be completed."));
    } finally {
      setBusy(false);
    }
  }

  const summary = result ?? preview;
  const skipped = summary ? summary.total - summary.ready : 0;
  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()}>
        {tr ? "Excel’den aktar" : "Import Excel"}
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-labelledby={titleId}
        onCancel={(event) => { if (busy) event.preventDefault(); }}
        onClose={reset}
      >
        <div className={styles.body}>
          <div className={styles.actions}>
            <h2 id={titleId}>{kind === "customers"
              ? (tr ? "Müşterileri Excel’den aktar" : "Import customers from Excel")
              : (tr ? "Lead’leri Excel’den aktar" : "Import leads from Excel")}</h2>
            <button type="button" onClick={() => void download()} disabled={busy}>
              {tr ? "Şablonu indir" : "Download template"}
            </button>
          </div>
          <label className={styles.field}>
            {tr ? "Doldurulan şablon (.xlsx)" : "Completed template (.xlsx)"}
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx"
              onChange={(event) => void read(event.currentTarget.files?.[0])}
              disabled={busy}
            />
          </label>

          {kind === "customers" && (agencies || owners || ownerLabel) ? (
            <div className={styles.assignments}>
              {agencies && <div className={styles.field}>
                <label htmlFor={`${titleId}-agency`}>{tr ? "Acente" : "Agency"}</label>
                <select id={`${titleId}-agency`} value={agencyId} disabled={busy || !!result} onChange={(event) => { setAgencyId(event.target.value); setPreview(null); }}>
                  <option value="">{tr ? "Acente seçilmedi" : "No agency selected"}</option>
                  {agencies.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                </select>
              </div>}
              {owners && <div className={styles.field}>
                <label htmlFor={`${titleId}-owner`}>{tr ? "Sorumlu" : "Owner"}</label>
                <select id={`${titleId}-owner`} value={ownerId} disabled={busy || !!result} onChange={(event) => { setOwnerId(event.target.value); setPreview(null); }}>
                  <option value="">{ownerLabel ?? (tr ? "Sorumlu seçilmedi" : "No owner selected")}</option>
                  {owners.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
                </select>
              </div>}
              {!owners && ownerLabel && <span>{tr ? "Sorumlu" : "Owner"} · {ownerLabel}</span>}
            </div>
          ) : null}

          {rows.length > 0 && !summary && (
            <div className={styles.tableWrap}>
              <table>
                <caption>{tr ? `${rows.length} satır okundu` : `${rows.length} rows read`}</caption>
                <thead><tr><th>{tr ? "Satır" : "Row"}</th><th>{excelFieldName("fullName", locale)}</th><th>{excelFieldName("phone", locale)}</th></tr></thead>
                <tbody>{rows.slice(0, 5).map((row) => (
                  <tr key={row.row}><td>{row.row}</td><td>{row.fullName || "—"}</td><td>{row.phone || "—"}</td></tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {summary && (
            <section className={styles.result} aria-live="polite">
              <strong>{result
                ? (tr ? `${result.created} kayıt eklendi` : `${result.created} records imported`)
                : (tr ? `${summary.ready} kayıt aktarıma hazır` : `${summary.ready} records ready to import`)}
                {" · "}{tr ? `${skipped} satır atlandı` : `${skipped} rows skipped`}
              </strong>
              {summary.issues.length > 0 && (
                <ul>{summary.issues.map((issue, index) => (
                  <li key={`${issue.row}:${issue.field}:${index}`}>
                    {tr ? `Satır ${issue.row}` : `Row ${issue.row}`} · {issueText(issue, locale)}
                  </li>
                ))}</ul>
              )}
            </section>
          )}
          {error && <div role="alert" className={styles.error}>{error}</div>}
          <div className={styles.footer}>
            <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>
              {tr ? "Kapat" : "Close"}
            </button>
            {!result && <button
              type="button"
              className="primary"
              disabled={busy || !rows.length || preview?.ready === 0}
              onClick={() => void request(preview ? "import" : "preview")}
            >
              {busy ? (tr ? "İşleniyor…" : "Processing…") : preview
                ? (tr ? `${preview.ready} kaydı aktar` : `Import ${preview.ready} records`)
                : (tr ? "Satırları kontrol et" : "Check rows")}
            </button>}
          </div>
        </div>
      </dialog>
    </>
  );
}

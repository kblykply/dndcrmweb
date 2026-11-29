"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import { authedFetch } from "@/lib/authedFetch";
import { useLanguage } from "@/app/_ui/LanguageProvider";
import {
  BULK_TEMPLATE_HEADERS,
  matrixToTsv,
  parseBulkText,
} from "./_lib/bulkParse";

export type AgencyOption = {
  id: string;
  name: string;
  city?: string | null;
  status?: string | null;
};

type RowStatus = "READY" | "CREATED" | "INVALID" | "DUPLICATE_IN_BATCH" | "EXISTING";

type BulkResultRow = {
  index: number;
  fullName: string;
  phone: string;
  email: string | null;
  status: RowStatus;
  reason?: string;
  duplicateOf?: number;
  leadId?: string;
  existingLead?: {
    id: string;
    fullName: string;
    status: string;
    agencyName: string | null;
  };
};

type BulkResult = {
  dryRun: boolean;
  agency: { id: string; name: string } | null;
  source: string | null;
  summary: {
    total: number;
    ready: number;
    created: number;
    invalid: number;
    duplicateInBatch: number;
    existing: number;
  };
  rows: BulkResultRow[];
};

const MAX_ROWS = 500;

const STATUS_TONE: Record<RowStatus, { bg: string; fg: string }> = {
  READY: { bg: "rgba(39,149,155,.14)", fg: "#1d6f74" },
  CREATED: { bg: "rgba(22,163,74,.14)", fg: "#15803d" },
  INVALID: { bg: "rgba(239,68,68,.12)", fg: "#b91c1c" },
  DUPLICATE_IN_BATCH: { bg: "rgba(234,179,8,.16)", fg: "#92400e" },
  EXISTING: { bg: "rgba(241,92,52,.14)", fg: "#b4441f" },
};

export function agencyOptionLabel(agency: AgencyOption) {
  return agency.city ? `${agency.name} · ${agency.city}` : agency.name;
}

function fill(template: string, values: Record<string, string | number>) {
  return Object.entries(values).reduce(
    (text, [key, value]) => text.split(`{${key}}`).join(String(value)),
    template,
  );
}

export default function LeadBulkEntry({
  agencies,
  agenciesError,
  onCreated,
  onClose,
}: {
  agencies: AgencyOption[];
  agenciesError?: string | null;
  onCreated: () => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const [agencyId, setAgencyId] = useState("");
  const [agencySearch, setAgencySearch] = useState("");
  const [source, setSource] = useState("");
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [busy, setBusy] = useState<"check" | "create" | "file" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<BulkResult | null>(null);
  const [checkedKey, setCheckedKey] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement | null>(null);

  const rows = useMemo(() => parseBulkText(text), [text]);
  const inputKey = JSON.stringify([agencyId, source.trim(), text]);
  const previewIsCurrent = result?.dryRun === true && checkedKey === inputKey;
  const stalePreview = result?.dryRun === true && checkedKey !== inputKey;

  const filteredAgencies = useMemo(() => {
    const q = agencySearch.trim().toLocaleLowerCase("tr-TR");
    if (!q) return agencies;
    return agencies.filter(
      (agency) =>
        agency.id === agencyId ||
        agencyOptionLabel(agency).toLocaleLowerCase("tr-TR").includes(q),
    );
  }, [agencies, agencySearch, agencyId]);

  const selectedAgency = agencies.find((agency) => agency.id === agencyId) || null;

  function describeError(e: unknown) {
    const message = e instanceof Error ? e.message : String(e || "");
    if (message.includes("Selected agency not found")) return t("leads.bulk.errors.agency");
    if (message.includes("At most")) return fill(t("leads.bulk.maxRows"), { n: MAX_ROWS });
    if (message.includes('"statusCode":403') || message.includes("Forbidden"))
      return t("leads.bulk.errors.forbidden");
    if (message.includes('"statusCode":404') || message.includes("Cannot POST"))
      return t("leads.bulk.errors.notDeployed");
    return message || t("leads.bulk.errors.generic");
  }

  async function submit(dryRun: boolean) {
    if (rows.length === 0) return;
    if (rows.length > MAX_ROWS) {
      setErr(fill(t("leads.bulk.maxRows"), { n: MAX_ROWS }));
      return;
    }
    setErr(null);
    setBusy(dryRun ? "check" : "create");
    const keyAtSubmit = inputKey;

    try {
      const data: BulkResult = await authedFetch("/leads/bulk", {
        method: "POST",
        body: JSON.stringify({
          agencyId: agencyId || null,
          source: source.trim() || null,
          dryRun,
          rows,
        }),
      });
      setResult(data);
      setCheckedKey(dryRun ? keyAtSubmit : null);
      if (!dryRun) {
        setText("");
        setFileName(null);
        if (data.summary.created > 0) onCreated();
      }
    } catch (e) {
      setErr(describeError(e));
    } finally {
      setBusy(null);
    }
  }

  async function readFile(file: File) {
    setErr(null);
    setBusy("file");
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith(".xlsx")) {
        const { Workbook } = await import("exceljs");
        const book = new Workbook();
        await book.xlsx.load(await file.arrayBuffer());
        const sheet = book.worksheets[0];
        if (!sheet) throw new Error(t("leads.bulk.errors.emptyFile"));
        const matrix: string[][] = [];
        sheet.eachRow({ includeEmpty: false }, (row) => {
          const cells: string[] = [];
          for (let col = 1; col <= Math.max(row.cellCount, 4); col++) {
            cells.push(String(row.getCell(col).text ?? "").trim());
          }
          matrix.push(cells);
        });
        setText(matrixToTsv(matrix));
      } else if (lower.endsWith(".csv") || lower.endsWith(".txt") || lower.endsWith(".tsv")) {
        setText((await file.text()).replace(/^﻿/, ""));
      } else {
        throw new Error(t("leads.bulk.errors.fileType"));
      }
      setFileName(file.name);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function downloadTemplate() {
    const { Workbook } = await import("exceljs");
    const book = new Workbook();
    book.creator = "DND CRM";
    const sheet = book.addWorksheet("Leadler");
    const header = sheet.addRow(BULK_TEMPLATE_HEADERS);
    header.font = { bold: true, color: { argb: "FFFFFFFF" } };
    header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF27959B" } };
    [28, 22, 30, 40].forEach((width, index) => {
      sheet.getColumn(index + 1).width = width;
    });
    // Keep phone numbers as typed (+90 533 …) instead of Excel numbers.
    sheet.getColumn(2).numFmt = "@";
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    const buffer = await book.xlsx.writeBuffer();
    const url = URL.createObjectURL(
      new Blob([buffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "toplu-lead-sablonu.xlsx";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function rowResultText(row: BulkResultRow) {
    if (row.status === "INVALID" && row.reason)
      return t(`leads.bulk.reasons.${row.reason}`);
    if (row.status === "DUPLICATE_IN_BATCH" && row.duplicateOf !== undefined)
      return fill(t("leads.bulk.duplicateOf"), { n: row.duplicateOf + 1 });
    return "";
  }

  const summary = result?.summary;

  return (
    <div className="card" style={{ display: "grid", gap: 14 }} data-testid="lead-bulk-entry">
      <div className="flex-between" style={{ gap: 10, flexWrap: "wrap" }}>
        <div style={{ display: "grid", gap: 4 }}>
          <div style={{ fontWeight: 900, fontSize: 16 }}>{t("leads.bulk.title")}</div>
          <div className="muted" style={{ fontSize: 13, maxWidth: 760 }}>
            {t("leads.bulk.intro")}
          </div>
        </div>
        <button onClick={onClose}>{t("common.close")}</button>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(240px, 1fr) minmax(240px, 1fr)",
          gap: 12,
        }}
      >
        <label style={{ display: "grid", gap: 6 }}>
          <span style={{ fontWeight: 800, fontSize: 13 }}>{t("leads.bulk.agency")}</span>
          <input
            value={agencySearch}
            onChange={(e) => setAgencySearch(e.target.value)}
            placeholder={t("leads.agencySearch")}
            aria-label={t("leads.agencySearch")}
          />
          <select
            value={agencyId}
            onChange={(e) => setAgencyId(e.target.value)}
            aria-label={t("leads.bulk.agency")}
            data-testid="bulk-agency-select"
          >
            <option value="">{t("leads.agencyNone")}</option>
            {filteredAgencies.map((agency) => (
              <option key={agency.id} value={agency.id}>
                {agencyOptionLabel(agency)}
              </option>
            ))}
          </select>
          {agenciesError ? (
            <span style={{ color: "#b91c1c", fontSize: 12 }}>{agenciesError}</span>
          ) : null}
        </label>

        <label style={{ display: "grid", gap: 6, alignContent: "start" }}>
          <span style={{ fontWeight: 800, fontSize: 13 }}>{t("leads.bulk.source")}</span>
          <input
            value={source}
            onChange={(e) => setSource(e.target.value)}
            placeholder={
              selectedAgency
                ? `${t("leads.agencyLabel")}: ${selectedAgency.name}`
                : t("leads.bulk.sourcePlaceholder")
            }
            maxLength={160}
          />
        </label>
      </div>

      {!agencyId ? (
        <div
          role="note"
          style={{
            background: "rgba(234,179,8,.12)",
            border: "1px solid rgba(234,179,8,.35)",
            borderRadius: 10,
            padding: "8px 12px",
            fontSize: 13,
          }}
        >
          {t("leads.bulk.noAgencyWarning")}
        </div>
      ) : null}

      <label style={{ display: "grid", gap: 6 }}>
        <span style={{ fontWeight: 800, fontSize: 13 }}>{t("leads.bulk.paste")}</span>
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setFileName(null);
          }}
          placeholder={t("leads.bulk.pastePlaceholder")}
          rows={8}
          spellCheck={false}
          style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13 }}
          data-testid="bulk-paste"
        />
      </label>

      <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input
          ref={fileInput}
          type="file"
          accept=".xlsx,.csv,.tsv,.txt"
          style={{ display: "none" }}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) readFile(file);
          }}
          data-testid="bulk-file"
        />
        <button onClick={() => fileInput.current?.click()} disabled={busy !== null}>
          {busy === "file" ? t("common.loading") : t("leads.bulk.file")}
        </button>
        <button onClick={downloadTemplate}>{t("leads.bulk.template")}</button>
        <span className="muted" style={{ fontSize: 13 }}>
          {fileName ? `${fileName} · ` : ""}
          {fill(t("leads.bulk.parsedCount"), { n: rows.length })}
        </span>
        <div style={{ flex: 1 }} />
        <button
          onClick={() => submit(true)}
          disabled={rows.length === 0 || busy !== null}
          data-testid="bulk-check"
        >
          {busy === "check" ? t("leads.bulk.checking") : t("leads.bulk.check")}
        </button>
        <button
          className="primary"
          onClick={() => submit(false)}
          disabled={!previewIsCurrent || !summary?.ready || busy !== null}
          data-testid="bulk-create"
        >
          {busy === "create"
            ? t("leads.bulk.creating")
            : fill(t("leads.bulk.create"), {
                n: previewIsCurrent && summary ? summary.ready : 0,
              })}
        </button>
      </div>

      {rows.length > MAX_ROWS ? (
        <div style={{ color: "#b91c1c", fontSize: 13 }}>
          {fill(t("leads.bulk.maxRows"), { n: MAX_ROWS })}
        </div>
      ) : null}

      {err ? (
        <pre
          style={{
            whiteSpace: "pre-wrap",
            margin: 0,
            background: "rgba(239,68,68,.08)",
            border: "1px solid rgba(239,68,68,.35)",
            borderRadius: 10,
            padding: "8px 12px",
          }}
        >
          {err}
        </pre>
      ) : null}

      {result && summary ? (
        <div style={{ display: "grid", gap: 10 }}>
          <div
            data-testid="bulk-summary"
            style={{
              fontWeight: 800,
              padding: "10px 12px",
              borderRadius: 10,
              background: result.dryRun ? "var(--surface-2)" : "rgba(22,163,74,.10)",
              border: "1px solid var(--stroke)",
            }}
          >
            {result.dryRun
              ? fill(t("leads.bulk.summary"), {
                  ready: summary.ready,
                  existing: summary.existing,
                  dup: summary.duplicateInBatch,
                  invalid: summary.invalid,
                })
              : fill(t("leads.bulk.createdSummary"), {
                  created: summary.created,
                  skipped: summary.total - summary.created,
                })}
            {result.agency ? (
              <span className="muted" style={{ fontWeight: 600 }}>
                {" "}
                · {t("leads.agencyLabel")}: {result.agency.name}
              </span>
            ) : null}
          </div>

          {stalePreview ? (
            <div style={{ color: "#92400e", fontSize: 13 }}>{t("leads.bulk.recheck")}</div>
          ) : null}

          <div style={{ maxHeight: 420, overflow: "auto", border: "1px solid var(--stroke)", borderRadius: 10 }}>
            <table>
              <thead>
                <tr>
                  <th style={{ width: 52 }}>{t("leads.bulk.table.row")}</th>
                  <th>{t("leads.bulk.table.name")}</th>
                  <th>{t("leads.bulk.table.phone")}</th>
                  <th>{t("leads.bulk.table.email")}</th>
                  <th style={{ width: 320 }}>{t("leads.bulk.table.result")}</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => {
                  const tone = STATUS_TONE[row.status];
                  const detail = rowResultText(row);
                  return (
                    <tr key={row.index} data-testid={`bulk-row-${row.status}`}>
                      <td className="muted">{row.index + 1}</td>
                      <td style={{ fontWeight: 700 }}>
                        {row.leadId ? (
                          <Link href={`/leads/${row.leadId}`}>{row.fullName}</Link>
                        ) : (
                          row.fullName || "—"
                        )}
                      </td>
                      <td>{row.phone || "—"}</td>
                      <td>{row.email || "—"}</td>
                      <td>
                        <span
                          style={{
                            background: tone.bg,
                            color: tone.fg,
                            borderRadius: 6,
                            padding: "3px 8px",
                            fontSize: 12,
                            fontWeight: 800,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {t(`leads.bulk.status.${row.status}`)}
                        </span>
                        {detail ? (
                          <span className="muted" style={{ fontSize: 12 }}>
                            {" "}
                            {detail}
                          </span>
                        ) : null}
                        {row.existingLead ? (
                          <div style={{ fontSize: 12, marginTop: 4 }}>
                            <Link href={`/leads/${row.existingLead.id}`}>
                              {row.existingLead.fullName}
                            </Link>{" "}
                            <span className="muted">
                              · {t(`leadStatuses.${row.existingLead.status}`)}
                              {row.existingLead.agencyName
                                ? ` · ${t("leads.agencyLabel")}: ${row.existingLead.agencyName}`
                                : ` · ${t("leads.bulk.existingNoAgency")}`}
                            </span>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="muted" style={{ fontSize: 12 }}>
            {t("leads.bulk.priorityNote")}
          </div>
        </div>
      ) : null}
    </div>
  );
}

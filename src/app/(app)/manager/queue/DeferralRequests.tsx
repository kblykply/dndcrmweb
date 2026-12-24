"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { authedFetch } from "@/lib/authedFetch";
import { getUser } from "@/lib/auth";
import { dateLabel, money, problem } from "../../finance/payment-tracking/_lib/utils";

type Request = {
  id: string;
  caseKey: string;
  customerName: string;
  unitCode: string | null;
  currency: string | null;
  overdueAmount: number | null;
  overdueAmountGBP: number | null;
  rateDate: string | null;
  trackingDate: string;
  reason: string;
  requester: { name: string } | null;
};

export default function DeferralRequests({ tr }: { tr: boolean }) {
  const t = (turkish: string, english: string) => tr ? turkish : english;
  const [rows, setRows] = useState<Request[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const allowed = getUser()?.role === "MANAGER";
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setRows(await authedFetch("/sales-ledger/deferral-requests") as Request[]);
    } catch (cause) {
      setError(problem(cause, tr).message);
    } finally {
      setLoading(false);
    }
  }, [tr]);
  useEffect(() => {
    if (allowed) void load();
  }, [allowed, load]);
  if (!allowed) return null;

  async function decide(request: Request, decision: "approve" | "reject") {
    setBusy(true);
    setError("");
    try {
      await authedFetch(`/sales-ledger/deferral-requests/${encodeURIComponent(request.id)}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setRows(current => current.filter(row => row.id !== request.id));
    } catch (cause) {
      setError(problem(cause, tr).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="card">
      <div className="flex-between">
        <h2>{t("Cari erteleme talepleri", "Account deferral requests")}</h2>
        <button type="button" onClick={() => void load()} disabled={loading || busy}>{t("Yenile", "Refresh")}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {loading ? <p role="status">{t("Talepler yükleniyor…", "Loading requests…")}</p> : rows.length === 0
        ? <p>{t("Onay bekleyen erteleme talebi yok.", "No deferral requests are awaiting approval.")}</p>
        : <div style={{ overflowX: "auto" }}>
          <table>
            <thead><tr>
              <th>{t("Müşteri / daire", "Customer / unit")}</th>
              <th>{t("Talep eden", "Requested by")}</th>
              <th>{t("Gecikmiş borç", "Overdue balance")}</th>
              <th>{t("Yeni takip tarihi", "New follow-up date")}</th>
              <th>{t("Gerekçe", "Reason")}</th>
              <th>{t("Karar", "Decision")}</th>
            </tr></thead>
            <tbody>{rows.map(row => <tr key={row.id}>
              <td><Link href={`/my-customer-accounts/${encodeURIComponent(row.caseKey)}`}>{row.customerName}</Link> · {row.unitCode || "—"}</td>
              <td>{row.requester?.name ?? "—"}</td>
              <td>
                {money(row.overdueAmount, tr)} {row.currency ?? ""}
                <div>{row.overdueAmountGBP === null ? t("GBP karşılığı doğrulanamadı", "GBP equivalent unavailable") : `${money(row.overdueAmountGBP, tr)} GBP`}
                  {row.rateDate && ` · ${dateLabel(row.rateDate, tr)}`}</div>
              </td>
              <td>{dateLabel(row.trackingDate, tr)}</td>
              <td style={{ overflowWrap: "anywhere", maxWidth: 280, whiteSpace: "pre-wrap" }}>{row.reason}</td>
              <td>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="primary" type="button" disabled={busy} onClick={() => void decide(row, "approve")}>{t("Onayla", "Approve")}</button>
                  <button type="button" disabled={busy} onClick={() => void decide(row, "reject")}>{t("Reddet", "Reject")}</button>
                </div>
              </td>
            </tr>)}</tbody>
          </table>
        </div>}
    </section>
  );
}

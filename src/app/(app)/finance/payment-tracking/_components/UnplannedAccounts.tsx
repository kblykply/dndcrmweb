"use client";

import { receiptLabels } from "../../_reports/receipts";
import SalesFollowupCell from "../../../my-customer-accounts/SalesFollowupCell";
import type { PaymentAssignee, UnplannedAccount } from "../_lib/types";
import { dateLabel, money } from "../_lib/utils";
import s from "../payment-tracking.module.css";

export default function UnplannedAccounts({
  accounts, expanded, tr, salesMode, loading, canAssign, assignees, refresh,
}: {
  accounts: UnplannedAccount[];
  expanded: boolean;
  tr: boolean;
  salesMode: boolean;
  loading: boolean;
  canAssign: boolean;
  assignees: PaymentAssignee[];
  refresh: () => Promise<void>;
}) {
  const t = (trText: string, enText: string) => tr ? trText : enText;
  const labels = receiptLabels(tr);
  return (
    <details className={`${s.panel} ${s.unplanned}`} open={expanded}>
      <summary>
        {t("Ödeme planı olmayan cariler", "Accounts without a payment plan")} · {accounts.length}
      </summary>
      <p>
        {t(
          "Daire kodu Logo cari ünvanından alınır. Bu kartlar borç ve gecikme toplamlarına dahil edilmez.",
          "Unit codes come from Logo account titles. These cards are excluded from balance and overdue totals.",
        )}
      </p>
      <div className={s.tableWrap}>
        <table className={s.table}>
          <thead>
            <tr>
              <th scope="col">{t("Müşteri / daire", "Customer / unit")}</th>
              <th scope="col">{t("Tahsilatlar", "Receipts")}</th>
              {salesMode && <th scope="col">{t("Sorumlu", "Owner")}</th>}
            </tr>
          </thead>
          <tbody>
            {accounts.map((account) => (
              <tr key={account.key}>
                <td>
                  <strong>{account.customerName}</strong>
                  <small>NeoCity · {account.identity.unitCode}</small>
                </td>
                <td>
                  {account.receipts.length === 0 ? t("Tahsilat kaydı yok", "No receipts") : (
                    <details open={accounts.length === 1}>
                      <summary>
                        {account.receipts.length} {t("tahsilat", "receipts")}
                      </summary>
                      {account.receipts.map((row, index) => (
                        <div key={index} className={s.receiptLine}>
                          <span>{dateLabel(row.date, tr)} · {labels[row.kind]}</span>
                          <strong>{money(row.amount, tr)} {row.currency}</strong>
                        </div>
                      ))}
                    </details>
                  )}
                </td>
                {salesMode && (
                  <td className={s.assignmentCell}>
                    <SalesFollowupCell
                      row={account}
                      tr={tr}
                      canAssign={canAssign}
                      assignees={assignees}
                      disabled={loading}
                      onAssigned={refresh}
                    />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

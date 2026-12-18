type SourceStatus = "MATCHED" | "SOURCE_ONLY" | "CONFLICT" | "SHARED" | "REVIEW";
export type CustomerContactSource = {
  channel: "PHONE" | "EMAIL";
  value: string;
  unitCode: string;
  source: "CRM" | "LOGO" | "LOGO_OTHER";
  sourceField: string;
  status: SourceStatus;
  createdAt: string;
};

const labels = {
  MATCHED: ["İki sistemde eşleşti", "Matches both systems"],
  SOURCE_ONLY: ["Tek kaynak", "Single source"],
  SHARED: ["Başka isimde de kayıtlı", "Also listed under another name"],
  CONFLICT: ["Kaynaklar farklı", "Sources differ"],
  REVIEW: ["Kontrol gerekli", "Needs review"],
};

export function CustomerContactSources({
  rows,
  locale,
}: {
  rows?: CustomerContactSource[];
  locale: string;
}) {
  if (!rows?.length) return null;
  const tr = locale === "tr";
  const groups = new Map<string, { row: CustomerContactSource; sources: Set<string> }>();
  for (const row of rows) {
    const value = row.channel === "PHONE"
      ? row.value.replace(/[^0-9]/g, "").replace(/^00/, "")
      : row.value.trim().toLowerCase();
    const key = JSON.stringify([row.unitCode, row.channel, value, row.status]);
    const group = groups.get(key) ?? { row, sources: new Set<string>() };
    const origin = row.source === "CRM" ? "CRM" : row.source === "LOGO_OTHER"
      ? (tr ? "Logo (diğer cari)" : "Logo (other account)") : "Logo";
    group.sources.add(origin);
    groups.set(key, group);
  }
  return (
    <details style={{ marginTop: 12, fontSize: 13 }}>
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>
        {tr ? "İletişim kaynakları ve alternatifler" : "Contact sources and alternatives"}
      </summary>
      <p className="muted">
        {tr ? "Kaynak karşılaştırması müşteri teyidi yerine geçmez." :
          "Matching records do not establish customer confirmation."}
      </p>
      {Array.from(groups, ([key, { row, sources }]) => (
        <div key={key} style={{ paddingBlock: 9, borderTop: "1px solid var(--stroke)", overflowWrap: "anywhere" }}>
          <div className="muted">
            {row.unitCode} · {Array.from(sources).join(" + ")} · {new Date(row.createdAt).toLocaleDateString(tr ? "tr-TR" : "en-GB")}
          </div>
          <strong>{row.value}</strong>
          <div style={{ fontWeight: ["CONFLICT", "SHARED", "REVIEW"].includes(row.status) ? 700 : 400 }}>
            {labels[row.status]?.[tr ? 0 : 1]}
          </div>
        </div>
      ))}
    </details>
  );
}

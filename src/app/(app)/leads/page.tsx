"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { authedFetch } from "@/lib/authedFetch";
import { getUser } from "@/lib/auth";
import LeadAvatar from "../../_ui/LeadAvatar";
import { useLanguage } from "@/app/_ui/LanguageProvider";
import LeadBulkEntry, { agencyOptionLabel, type AgencyOption } from "./LeadBulkEntry";

const STATUSES = [
  "ALL",
  "NEW",
  "WORKING",
  "SALES_READY",
  "MANAGER_REVIEW",
  "ASSIGNED",
  "WON",
  "LOST",
] as const;

const OUTCOMES = [
  { key: "OPENED", labelKey: "leadOutcomes.OPENED", fallback: "Opened / Connected" },
  { key: "NO_ANSWER", labelKey: "leadOutcomes.NO_ANSWER", fallback: "No answer" },
  { key: "BUSY", labelKey: "leadOutcomes.BUSY", fallback: "Busy" },
  { key: "UNREACHABLE", labelKey: "leadOutcomes.UNREACHABLE", fallback: "Unreachable" },
  { key: "CALL_AGAIN", labelKey: "leadOutcomes.CALL_AGAIN", fallback: "Call again" },
  { key: "INTERESTED", labelKey: "leadOutcomes.INTERESTED", fallback: "Interested" },
  { key: "NOT_INTERESTED", labelKey: "leadOutcomes.NOT_INTERESTED", fallback: "Not interested" },
  { key: "QUALIFIED", labelKey: "leadOutcomes.QUALIFIED", fallback: "Qualified" },
  { key: "WON", labelKey: "leadOutcomes.WON", fallback: "Won" },
  { key: "LOST", labelKey: "leadOutcomes.LOST", fallback: "Lost" },
  { key: "WRONG_NUMBER", labelKey: "leadOutcomes.WRONG_NUMBER", fallback: "Wrong number" },
] as const;

const INTEREST_FILTERS = [
  { key: "active", labelKey: "leads.interest.active", fallback: "Active leads" },
  {
    key: "notInterested",
    labelKey: "leads.interest.notInterested",
    fallback: "Not interested",
  },
  { key: "all", labelKey: "leads.interest.all", fallback: "All leads" },
] as const;

type LeadRow = {
  id: string;
  fullName: string;
  phone: string;
  email?: string | null;
  source?: string | null;
  status: string;
  nextFollowUpAt?: string | null;
  lastActivityAt?: string | null;
  newPriorityAt?: string | null;
  avatarUrl?: string | null;
  agencyId?: string | null;
  agency?: { id: string; name: string } | null;
};

function normalizePhoneForWa(phone: string) {
  return String(phone || "").replace(/\D/g, "");
}

function toDatetimeLocal(hoursFromNow: number) {
  const dt = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}T${pad(
    dt.getHours(),
  )}:${pad(dt.getMinutes())}`;
}

function followTone(nextFollowUpAt?: string | null) {
  if (!nextFollowUpAt) return "none" as const;

  const now = Date.now();
  const t = new Date(nextFollowUpAt).getTime();

  const startToday = new Date();
  startToday.setHours(0, 0, 0, 0);

  const endToday = new Date();
  endToday.setHours(23, 59, 59, 999);

  if (t < now) return "danger" as const;
  if (t >= startToday.getTime() && t <= endToday.getTime()) return "warning" as const;

  const week = now + 7 * 24 * 60 * 60 * 1000;
  if (t <= week) return "info" as const;

  return "none" as const;
}

function safeTranslate(
  t: (path: string) => string,
  path: string,
  fallback?: string | null,
) {
  const translated = t(path);
  if (translated === path) return fallback ?? path;
  return translated;
}

function formatFollowText(
  nextFollowUpAt: string | null | undefined,
  locale: "tr" | "en",
  t: (path: string) => string,
) {
  if (!nextFollowUpAt) return t("leads.noFollowUp");
  return new Date(nextFollowUpAt).toLocaleString(locale === "tr" ? "tr-TR" : "en-US");
}

function normalizeErrorMessage(
  input: unknown,
  t: (path: string) => string,
  locale: "tr" | "en",
) {
  const text = String(input || "");

  if (
    text.includes("Internal server error") ||
    text.includes('"statusCode":500') ||
    text.includes("P2028") ||
    text.includes("Unable to start a transaction in the given time") ||
    text.includes("Transaction API error")
  ) {
    return locale === "tr"
      ? "Sunucuda geçici bir yoğunluk oluştu. Lütfen tekrar deneyin."
      : "The server is temporarily busy. Please try again.";
  }

  if (text.includes("Unauthorized")) {
    return locale === "tr" ? "Oturum süresi doldu." : "Your session has expired.";
  }

  if (text.includes("fullName is required")) {
    return locale === "tr" ? "Ad soyad zorunludur." : "Full name is required.";
  }

  if (text.includes("phone is required")) {
    return locale === "tr" ? "Telefon zorunludur." : "Phone is required.";
  }

  if (text.includes("summary is required")) {
    return locale === "tr" ? "Özet zorunludur." : "Summary is required.";
  }

  if (text.includes("Invalid nextFollowUpAt")) {
    return locale === "tr" ? "Geçersiz takip tarihi." : "Invalid follow-up date.";
  }

  return text;
}

export default function LeadsPage() {
  const { t, locale } = useLanguage();

  const [mounted, setMounted] = useState(false);
  const [me, setMe] = useState<any>(null);

  const [leads, setLeads] = useState<LeadRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);
  const requestId = useRef(0);
  const pendingRequest = useRef<AbortController | null>(null);
  const totalCache = useRef<{
    key: string;
    total: number;
    expiresAt: number;
  } | null>(null);

  const [statusFilter, setStatusFilter] =
    useState<(typeof STATUSES)[number]>("ALL");
  const [interestFilter, setInterestFilter] =
    useState<(typeof INTEREST_FILTERS)[number]["key"]>("active");
  const [q, setQ] = useState("");
  const [searchInput, setSearchInput] = useState("");

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const [showCreate, setShowCreate] = useState(false);
  const [showBulk, setShowBulk] = useState(false);
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [source, setSource] = useState("Website");
  const [createAgencyId, setCreateAgencyId] = useState("");

  // "" = all, "any" = leads that came through an agency, "none" = without, else an agency id.
  const [agencyFilter, setAgencyFilter] = useState(() =>
    typeof window === "undefined"
      ? ""
      : new URLSearchParams(window.location.search).get("agencyId")?.trim() || "",
  );
  const [agencies, setAgencies] = useState<AgencyOption[]>([]);
  const [agenciesError, setAgenciesError] = useState<string | null>(null);

  const [followById, setFollowById] = useState<Record<string, string>>({});
  const [outcomeById, setOutcomeById] = useState<Record<string, string>>({});
  const [callNoteById, setCallNoteById] = useState<Record<string, string>>({});
  const [savingCallId, setSavingCallId] = useState<string | null>(null);
  const [savingFollowId, setSavingFollowId] = useState<string | null>(null);

  const canCreate = me?.role === "CALLCENTER" || me?.role === "ADMIN";

  async function load(
    nextPage = page,
    nextStatus = statusFilter,
    nextQ = q,
    nextPageSize = pageSize,
    nextInterest = interestFilter,
    options: { reuseTotal?: boolean } = {},
  ): Promise<void> {
    const currentRequestId = ++requestId.current;
    pendingRequest.current?.abort();
    const controller = new AbortController();
    pendingRequest.current = controller;
    const isCurrent = () =>
      requestId.current === currentRequestId && !controller.signal.aborted;
    const nextAgency = agencyFilter;
    const countKey = JSON.stringify([
      me?.id ?? null,
      me?.role ?? null,
      nextStatus,
      nextInterest,
      nextQ.trim(),
      nextAgency,
    ]);
    const cachedTotal =
      options.reuseTotal &&
      totalCache.current?.key === countKey &&
      totalCache.current.expiresAt > Date.now()
        ? totalCache.current.total
        : undefined;
    setErr(null);
    setLoading(true);

    try {
      const params = new URLSearchParams();

      if (nextStatus !== "ALL") params.set("status", nextStatus);
      if (nextQ.trim()) params.set("q", nextQ.trim());
      params.set("interest", nextInterest);
      if (nextAgency) params.set("agencyId", nextAgency);

      params.set("page", String(nextPage));
      params.set("pageSize", String(nextPageSize));
      if (cachedTotal !== undefined) params.set("includeTotal", "false");

      const res = await authedFetch(`/leads?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!isCurrent()) return;
      const items: LeadRow[] = Array.isArray(res?.items) ? res.items : [];
      if (nextPage > 1 && items.length === 0) {
        // Another user may have removed the last page since our count was read.
        // A fresh first page restores both the visible rows and the pagination.
        totalCache.current = null;
        await load(1, nextStatus, nextQ, nextPageSize, nextInterest);
        return;
      }
      const resolvedTotal = res?.total == null ? cachedTotal : Number(res.total);
      const resolvedPageSize = Number(res?.pageSize || nextPageSize);
      if (typeof resolvedTotal !== "number" || !Number.isFinite(resolvedTotal)) {
        throw new Error(
          locale === "tr"
            ? "Liste toplamı alınamadı. Lütfen yeniden arayın."
            : "The list total could not be loaded. Please search again.",
        );
      }
      // Only a fresh server count renews the short-lived pagination cache.
      if (res?.total != null) {
        totalCache.current = {
          key: countKey,
          total: resolvedTotal,
          expiresAt: Date.now() + 30_000,
        };
      }

      setLeads(items);
      setTotal(resolvedTotal);
      setTotalPages(Math.max(1, Math.ceil(resolvedTotal / resolvedPageSize)));
      setPage(Number(res?.page || nextPage));
      setPageSize(resolvedPageSize);
      setHasLoaded(true);

      setFollowById((prev) => {
        const next = { ...prev };
        for (const l of items) {
          if (next[l.id] === undefined) next[l.id] = "";
        }
        return next;
      });

      setOutcomeById((prev) => {
        const next = { ...prev };
        for (const l of items) {
          if (next[l.id] === undefined) next[l.id] = "NO_ANSWER";
        }
        return next;
      });

      setCallNoteById((prev) => {
        const next = { ...prev };
        for (const l of items) {
          if (next[l.id] === undefined) next[l.id] = "";
        }
        return next;
      });
    } catch (e: unknown) {
      if (isCurrent())
        setErr(normalizeErrorMessage(e instanceof Error ? e.message : e, t, locale));
    } finally {
      if (isCurrent()) {
        pendingRequest.current = null;
        setLoading(false);
      }
    }
  }

  async function createLead() {
    const cleanFullName = fullName.trim();
    const cleanPhone = phone.trim();
    const cleanSource = source.trim();

    if (!cleanFullName || !cleanPhone) {
      setErr(
        locale === "tr"
          ? "Ad soyad ve telefon zorunludur."
          : "Full name and phone are required.",
      );
      return;
    }

    setErr(null);

    try {
      await authedFetch("/leads", {
        method: "POST",
        body: JSON.stringify({
          fullName: cleanFullName,
          phone: cleanPhone,
          source: cleanSource || undefined,
          ...(createAgencyId ? { agencyId: createAgencyId } : {}),
        }),
      });

      setFullName("");
      setPhone("");
      setSource("Website");
      setCreateAgencyId("");
      setShowCreate(false);

      totalCache.current = null;
      await load(1, statusFilter, q, pageSize, interestFilter);
    } catch (e: any) {
      setErr(normalizeErrorMessage(e?.message || e, t, locale));
    }
  }

  async function saveOutcome(leadId: string) {
    setErr(null);
    setSavingCallId(leadId);

    try {
      const outcome = outcomeById[leadId] || "NO_ANSWER";
      const note = (callNoteById[leadId] || "").trim();

      const body: any = {
        type: "CALL",
        callOutcome: outcome,
        summary: `${t("leads.callSummary")}: ${safeTranslate(
          t,
          `leadOutcomes.${outcome}`,
          outcome,
        )}`,
      };

      if (note) {
        body.details = note;
      }

      await authedFetch(`/leads/${leadId}/activity`, {
        method: "POST",
        body: JSON.stringify(body),
      });

      setCallNoteById((p) => ({ ...p, [leadId]: "" }));
      totalCache.current = null;
      await load(page, statusFilter, q, pageSize, interestFilter);
    } catch (e: any) {
      setErr(normalizeErrorMessage(e?.message || e, t, locale));
    } finally {
      setSavingCallId(null);
    }
  }

  async function saveFollowUp(leadId: string) {
    setErr(null);
    setSavingFollowId(leadId);

    try {
      const followLocal = followById[leadId] || "";

      if (!followLocal) {
        throw new Error(
          locale === "tr" ? "Takip tarihi seçin." : "Select a follow-up date.",
        );
      }

      const parsed = new Date(followLocal);
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(locale === "tr" ? "Geçersiz takip tarihi." : "Invalid follow-up date.");
      }

      await authedFetch(`/leads/${leadId}/follow-up`, {
        method: "PATCH",
        body: JSON.stringify({ nextFollowUpAt: parsed.toISOString() }),
      });

      setFollowById((p) => ({ ...p, [leadId]: "" }));
      totalCache.current = null;
      await load(page, statusFilter, q, pageSize, interestFilter);
    } catch (e: any) {
      setErr(normalizeErrorMessage(e?.message || e, t, locale));
    } finally {
      setSavingFollowId(null);
    }
  }

  function preset(leadId: string, hours: number) {
    setFollowById((p) => ({ ...p, [leadId]: toDatetimeLocal(hours) }));
  }

  function runSearch() {
    const nextQ = searchInput.trim();
    setQ(nextQ);
    setPage(1);
    load(1, statusFilter, nextQ, pageSize, interestFilter);
  }

  async function loadAgencies() {
    try {
      const res = await authedFetch("/leads/agency-options");
      setAgencies(Array.isArray(res?.items) ? res.items : []);
      setAgenciesError(null);
    } catch {
      setAgencies([]);
      setAgenciesError(t("leads.agencyOptionsError"));
    }
  }

  useEffect(() => {
    setMounted(true);
    setMe(getUser());
    return () => {
      pendingRequest.current?.abort();
      totalCache.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    load(1, statusFilter, q, pageSize, interestFilter);
    loadAgencies();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted]);

  useEffect(() => {
    if (!mounted) return;
    setPage(1);
    load(1, statusFilter, q, pageSize, interestFilter);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, interestFilter, pageSize, agencyFilter]);

  const pageInfoText = useMemo(() => {
    if (!hasLoaded) return loading ? t("common.loading") : "—";
    if (!total) return t("common.noRecords");
    const start = (page - 1) * pageSize + 1;
    const end = Math.min(page * pageSize, total);
    return `${start}-${end} / ${total}`;
  }, [hasLoaded, loading, page, pageSize, total, t]);

  if (!mounted) return <div>{t("common.loading")}</div>;

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="flex-between">
        <div style={{ display: "grid", gap: 4 }}>
          <div style={{ color: "var(--text-secondary)", fontSize: 13 }}>
            {t("leads.label")}
          </div>
          <div
            style={{
              display: "flex",
              gap: 10,
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <div style={{ fontSize: 24, fontWeight: 900 }}>{t("leads.title")}</div>
            <span className="badge" style={{ fontWeight: 800 }}>
              {hasLoaded ? total : "—"} {t("leads.leadCount")}
            </span>
          </div>
        </div>

        <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          {canCreate ? (
            <button
              onClick={() => {
                setShowBulk((v) => !v);
                setShowCreate(false);
              }}
              data-testid="open-bulk-entry"
            >
              {showBulk ? t("common.close") : t("leads.bulkButton")}
            </button>
          ) : null}
          <button
            onClick={() => {
              setShowCreate((v) => !v);
              setShowBulk(false);
            }}
            className={canCreate ? "primary" : ""}
            disabled={!canCreate}
          >
            {showCreate ? t("common.close") : t("leads.newLead")}
          </button>
        </div>
      </div>

      <div
        role="tablist"
        style={{ borderBottom: "1px solid var(--stroke)", display: "flex", gap: 18 }}
      >
        {[
          { key: "all", label: t("leads.title"), active: agencyFilter !== "any", next: "" },
          {
            key: "partners",
            label: t("leads.referencePartners"),
            active: agencyFilter === "any",
            next: "any",
          },
        ].map((tab) => (
          <button
            key={tab.key}
            role="tab"
            aria-selected={tab.active}
            onClick={() => setAgencyFilter(tab.next)}
            style={{
              padding: "12px 2px",
              fontWeight: tab.active ? 800 : 700,
              color: tab.active ? "inherit" : "var(--text-secondary)",
              background: "none",
              border: "none",
              borderBottom: tab.active
                ? "2px solid var(--text-primary)"
                : "2px solid transparent",
              borderRadius: 0,
              cursor: "pointer",
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {showBulk && canCreate ? (
        <LeadBulkEntry
          agencies={agencies}
          agenciesError={agenciesError}
          onClose={() => setShowBulk(false)}
          onCreated={() => {
            totalCache.current = null;
            load(1, statusFilter, q, pageSize, interestFilter);
          }}
        />
      ) : null}

      {showCreate && canCreate ? (
        <div className="card" style={{ display: "grid", gap: 10 }}>
          <div style={{ fontWeight: 900 }}>{t("leads.createTitle")}</div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr 1fr auto",
              gap: 10,
            }}
          >
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={t("leads.fields.fullName")}
            />
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder={t("leads.fields.phone")}
            />
            <input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder={t("leads.fields.source")}
            />
            <select
              value={createAgencyId}
              onChange={(e) => {
                const next = e.target.value;
                const agency = agencies.find((a) => a.id === next);
                setCreateAgencyId(next);
                // Suggest the agency as the source unless something specific was typed.
                if (agency && (!source.trim() || source === "Website"))
                  setSource(`${t("leads.agencyLabel")}: ${agency.name}`);
              }}
              aria-label={t("leads.agencyOptional")}
              data-testid="create-agency-select"
            >
              <option value="">{t("leads.agencyOptional")}</option>
              {agencies.map((agency) => (
                <option key={agency.id} value={agency.id}>
                  {agencyOptionLabel(agency)}
                </option>
              ))}
            </select>
            <button
              className="primary"
              onClick={createLead}
              disabled={!fullName.trim() || !phone.trim()}
            >
              {t("common.create")}
            </button>
          </div>

          {err ? <pre style={{ whiteSpace: "pre-wrap" }}>{err}</pre> : null}
        </div>
      ) : null}

      <div className="card" style={{ padding: 12 }}>
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(220px,1fr) 190px 190px 220px 130px auto",
            gap: 10,
            alignItems: "center",
          }}
        >
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={t("leads.searchPlaceholder")}
            onKeyDown={(e) => {
              if (e.key === "Enter") runSearch();
            }}
          />

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as (typeof STATUSES)[number])}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s === "ALL"
                  ? t("leads.allStatuses")
                  : safeTranslate(t, `leadStatuses.${s}`, s)}
              </option>
            ))}
          </select>

          <select
            value={interestFilter}
            onChange={(e) =>
              setInterestFilter(
                e.target.value as (typeof INTEREST_FILTERS)[number]["key"],
              )
            }
          >
            {INTEREST_FILTERS.map((item) => (
              <option key={item.key} value={item.key}>
                {safeTranslate(t, item.labelKey, item.fallback)}
              </option>
            ))}
          </select>

          <select
            value={agencyFilter}
            onChange={(e) => setAgencyFilter(e.target.value)}
            aria-label={t("leads.agencyLabel")}
            data-testid="agency-filter"
          >
            <option value="">{t("leads.agencyFilterAll")}</option>
            <option value="any">{t("leads.agencyFilterAny")}</option>
            <option value="none">{t("leads.agencyFilterNone")}</option>
            {agencies.map((agency) => (
              <option key={agency.id} value={agency.id}>
                {agencyOptionLabel(agency)}
              </option>
            ))}
          </select>

          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
          >
            <option value={25}>25 / {t("agencies.perPage")}</option>
            <option value={50}>50 / {t("agencies.perPage")}</option>
            <option value={100}>100 / {t("agencies.perPage")}</option>
          </select>

          <button onClick={runSearch} disabled={loading}>
            {loading ? t("common.loading") : t("common.search")}
          </button>
        </div>

        {err ? (
          <pre style={{ whiteSpace: "pre-wrap", marginTop: 10 }}>{err}</pre>
        ) : null}
      </div>

      <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        <table aria-busy={loading}>
          <thead>
            <tr>
              <th style={{ width: 44 }}>
                <input type="checkbox" readOnly />
              </th>
              <th>{t("leads.table.name")}</th>
              <th>{t("leads.table.contact")}</th>
              <th>{t("leads.table.status")}</th>
              <th style={{ width: 260 }}>{t("leads.table.followUp")}</th>
              <th style={{ width: 300 }}>{t("leads.table.callResult")}</th>
              <th style={{ width: 120 }}>{t("leads.table.save")}</th>
            </tr>
          </thead>

          <tbody>
            {leads.map((l) => {
              const tone = followTone(l.nextFollowUpAt);
              const savingCall = savingCallId === l.id;
              const savingFollow = savingFollowId === l.id;
              const hasFollowDraft = Boolean(followById[l.id]);

              return (
                <tr key={l.id}>
                  <td>
                    <input type="checkbox" readOnly />
                  </td>

                  <td style={{ minWidth: 260 }}>
                    <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                      <LeadAvatar avatarUrl={l.avatarUrl} name={l.fullName} size={30} />
                      <Link href={`/leads/${l.id}`} style={{ fontWeight: 800 }}>
                        {l.fullName}
                      </Link>
                      {l.newPriorityAt ? (
                        <span
                          data-testid="new-lead-badge"
                          style={{
                            background: "#b91c1c",
                            color: "#fff",
                            borderRadius: 6,
                            padding: "4px 9px",
                            fontSize: 12,
                            fontWeight: 800,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {t("leadStatuses.NEW")}
                        </span>
                      ) : null}
                    </div>

                    <div
                      style={{
                        marginTop: 6,
                        color: "var(--text-secondary)",
                        fontSize: 12,
                        lineHeight: 1.45,
                      }}
                    >
                      {t("leads.sourceLabel")}: {l.source || "-"}
                    </div>
                    {l.agency ? (
                      <button
                        type="button"
                        onClick={() => setAgencyFilter(l.agency!.id)}
                        title={t("leads.agencyLabel")}
                        data-testid="lead-agency-badge"
                        style={{
                          marginTop: 6,
                          background: "rgba(39,149,155,.12)",
                          color: "#1d6f74",
                          border: "1px solid rgba(39,149,155,.35)",
                          borderRadius: 999,
                          padding: "2px 9px",
                          fontSize: 12,
                          fontWeight: 800,
                          cursor: "pointer",
                        }}
                      >
                        {t("leads.agencyLabel")}: {l.agency.name}
                      </button>
                    ) : null}
                  </td>

                  <td style={{ minWidth: 240 }}>
                    <div style={{ display: "grid", gap: 4 }}>
                      <div style={{ fontWeight: 700 }}>{l.email || "-"}</div>
                      <div style={{ color: "var(--text-secondary)", fontSize: 12 }}>
                        {l.phone}
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: 10,
                          flexWrap: "wrap",
                          marginTop: 4,
                        }}
                      >
                        <a href={`tel:${l.phone}`}>{t("leads.call")}</a>
                        <a
                          href={`https://wa.me/${normalizePhoneForWa(l.phone)}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          WhatsApp
                        </a>
                      </div>
                    </div>
                  </td>

                  <td>
                    <span className="badge">
                      {safeTranslate(t, `leadStatuses.${l.status}`, l.status)}
                    </span>
                  </td>

                  <td>
                    <div style={{ display: "grid", gap: 10 }}>
                      <span
                        className={`badge ${
                          tone === "danger"
                            ? "danger"
                            : tone === "warning"
                              ? "warning"
                              : tone === "info"
                                ? "info"
                                : ""
                        }`}
                        style={{
                          justifySelf: "start",
                          fontWeight: 800,
                          padding: "8px 12px",
                        }}
                      >
                        {formatFollowText(l.nextFollowUpAt, locale, t)}
                      </span>

                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button onClick={() => preset(l.id, 24)}>+1{t("leads.dayShort")}</button>
                        <button onClick={() => preset(l.id, 72)}>+3{t("leads.dayShort")}</button>
                        <button onClick={() => preset(l.id, 168)}>+7{t("leads.dayShort")}</button>
                      </div>

                      <input
                        type="datetime-local"
                        value={followById[l.id] ?? ""}
                        onChange={(e) =>
                          setFollowById((p) => ({ ...p, [l.id]: e.target.value }))
                        }
                      />

                      <button
                        onClick={() => saveFollowUp(l.id)}
                        disabled={savingFollow || !hasFollowDraft}
                      >
                        {savingFollow ? t("leads.saving") : t("leads.saveFollowUp")}
                      </button>
                    </div>
                  </td>

                  <td>
                    <div style={{ display: "grid", gap: 8 }}>
                      <select
                        value={outcomeById[l.id] ?? "NO_ANSWER"}
                        onChange={(e) =>
                          setOutcomeById((p) => ({ ...p, [l.id]: e.target.value }))
                        }
                      >
                        {OUTCOMES.map((o) => (
                          <option key={o.key} value={o.key}>
                            {safeTranslate(t, o.labelKey, o.fallback)}
                          </option>
                        ))}
                      </select>

                      <textarea
                        value={callNoteById[l.id] ?? ""}
                        onChange={(e) =>
                          setCallNoteById((p) => ({ ...p, [l.id]: e.target.value }))
                        }
                        rows={2}
                        placeholder={t("leads.callNotePlaceholder")}
                        style={{ resize: "vertical", minHeight: 64 }}
                      />
                    </div>
                  </td>

                  <td>
                    <button
                      className="primary"
                      onClick={() => saveOutcome(l.id)}
                      disabled={savingCall}
                    >
                      {savingCall ? t("leads.saving") : t("leads.saveCall")}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {loading && leads.length === 0 ? (
          <div role="status" style={{ padding: 14, color: "var(--text-secondary)" }}>
            {t("common.loading")}
          </div>
        ) : null}
        {!loading && !err && leads.length === 0 ? (
          <div style={{ padding: 14, color: "var(--text-secondary)" }}>
            {t("leads.noLeads")}
          </div>
        ) : null}
      </div>

      <div className="card" style={{ padding: 12 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 10,
            flexWrap: "wrap",
          }}
        >
          <div className="muted" style={{ fontSize: 13 }}>
            {pageInfoText}
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button
              onClick={() =>
                load(Math.max(1, page - 1), statusFilter, q, pageSize, interestFilter, { reuseTotal: true })
              }
              disabled={page <= 1 || loading}
            >
              {t("common.previous")}
            </button>

            <span style={{ fontSize: 13, fontWeight: 700 }}>
              {t("agencies.page")} {page} / {totalPages}
            </span>

            <button
              onClick={() =>
                load(Math.min(totalPages, page + 1), statusFilter, q, pageSize, interestFilter, { reuseTotal: true })
              }
              disabled={page >= totalPages || loading}
            >
              {t("common.next")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

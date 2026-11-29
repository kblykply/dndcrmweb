"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { authedFetch } from "@/lib/authedFetch";
import { getUser } from "@/lib/auth";
import { useLanguage } from "@/app/_ui/LanguageProvider";
import Link from "next/link";

type AgencyStatus = "ACTIVE" | "PASSIVE" | "PROSPECT" | "DEALING" | "CLOSED";
type TaskStatus = "TODO" | "IN_PROGRESS" | "DONE" | "CANCELLED";
type TaskPriority = "LOW" | "MEDIUM" | "HIGH";

type UserRow = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type AgencyDetail = {
  id: string;
  name: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  city?: string | null;
  country?: string | null;
  address?: string | null;
  website?: string | null;
  source?: string | null;
  notesSummary?: string | null;
  status: AgencyStatus;
  createdAt?: string;
  updatedAt?: string;
  manager?: { id: string; name: string; email: string } | null;
  assignedSales?: { id: string; name: string; email: string; role?: string } | null;
  salesHistory?: Array<{
    id: string;
    createdAt: string;
    previousSalesName?: string | null;
    previousSalesEmail?: string | null;
    previousSalesRole?: string | null;
    newSalesName?: string | null;
    newSalesEmail?: string | null;
    newSalesRole?: string | null;
    changedByName?: string | null;
    changedByEmail?: string | null;
    changedByRole?: string | null;
    previousSales?: { id: string; name: string; email?: string | null; role?: string | null } | null;
    newSales?: { id: string; name: string; email?: string | null; role?: string | null } | null;
    changedBy?: { id: string; name: string; email?: string | null; role?: string | null } | null;
  }>;
  canSeeContactDetails?: boolean;
  canEdit?: boolean;
  leads?: Array<{
    id: string;
    fullName: string;
    status: string;
    createdAt: string;
    assignedSalesId?: string | null;
  }>;
  _count?: { leads?: number };
  notes?: Array<{
    id: string;
    note: string;
    createdAt: string;
    createdBy?: { id: string; name: string; email: string };
  }>;
};

const AGENCY_STATUS_OPTIONS: AgencyStatus[] = [
  "ACTIVE",
  "PASSIVE",
  "PROSPECT",
  "DEALING",
  "CLOSED",
];

const TASK_STATUS_OPTIONS: TaskStatus[] = [
  "TODO",
  "IN_PROGRESS",
  "DONE",
  "CANCELLED",
];

const TASK_PRIORITY_OPTIONS: TaskPriority[] = ["LOW", "MEDIUM", "HIGH"];

function badgeClass(status?: string) {
  if (status === "ACTIVE" || status === "DEALING" || status === "DONE") return "success";
  if (status === "PROSPECT" || status === "IN_PROGRESS") return "info";
  if (status === "PASSIVE" || status === "MEDIUM") return "warning";
  if (status === "CLOSED" || status === "CANCELLED") return "danger";
  return "";
}

function safeTranslate(
  t: (path: string) => string,
  path: string,
  fallback?: string | null,
) {
  const translated = t(path);
  return translated === path ? fallback ?? path : translated;
}

function formatDateTime(date: string | undefined | null, locale: "tr" | "en") {
  if (!date) return "-";
  return new Date(date).toLocaleString(locale === "tr" ? "tr-TR" : "en-US");
}

function userLabel(
  user: { name?: string | null; role?: string | null } | undefined | null,
  locale: "tr" | "en",
  fallback?: { name?: string | null; role?: string | null },
) {
  const name = user?.name || fallback?.name;
  const role = user?.role || fallback?.role;
  if (!name) return locale === "tr" ? "Atanmamış" : "Unassigned";
  return role ? `${name} (${role})` : name;
}

export default function AgencyDetailPage() {
  const { t, locale } = useLanguage();

  const params = useParams();
  const rawId = (params as any)?.id as string | string[] | undefined;
  const agencyId = Array.isArray(rawId) ? rawId[0] : rawId;

  const [mounted, setMounted] = useState(false);
  const [me, setMe] = useState<any>(null);

  const [agency, setAgency] = useState<AgencyDetail | null>(null);
  const [salesUsers, setSalesUsers] = useState<UserRow[]>([]);
  const [assignableUsers, setAssignableUsers] = useState<UserRow[]>([]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [address, setAddress] = useState("");
  const [website, setWebsite] = useState("");
  const [source, setSource] = useState("");
  const [notesSummary, setNotesSummary] = useState("");
  const [status, setStatus] = useState<AgencyStatus>("ACTIVE");
  const [assignedSalesId, setAssignedSalesId] = useState("");

  const [newNote, setNewNote] = useState("");

  const [meetingTitle, setMeetingTitle] = useState("");
  const [meetingNotes, setMeetingNotes] = useState("");
  const [meetingAt, setMeetingAt] = useState("");

  const [taskTitle, setTaskTitle] = useState("");
  const [taskDescription, setTaskDescription] = useState("");
  const [taskDueAt, setTaskDueAt] = useState("");
  const [taskAssignedToId, setTaskAssignedToId] = useState("");
  const [taskPriority, setTaskPriority] = useState<TaskPriority>("MEDIUM");

  const [meetings, setMeetings] = useState<any[]>([]);
  const [tasks, setTasks] = useState<any[]>([]);

  const role = me?.role as string | undefined;
  const isAdmin = role === "ADMIN";
  const isManager = role === "MANAGER";
  const isSales = role === "SALES";

  const canManage = isManager || isAdmin;
  const canNote = isManager || isAdmin || isSales;

  const isOwnAgency = !!agency && !!me?.id && agency.assignedSales?.id === me.id;

  const canSeeContactDetails =
    !isSales || agency?.canSeeContactDetails === true || isOwnAgency;

  const canSalesEditAgency = isSales && (agency?.canEdit === true || isOwnAgency);
  const canEditAgencyInfo = canManage || canSalesEditAgency;

  const canCreateTask = canManage || isSales;
  const canUpdateTaskStatus = canManage || isSales;

  const notesList = agency?.notes || [];

  function hiddenText() {
    return safeTranslate(t, "common.hidden", locale === "tr" ? "Gizli" : "Hidden");
  }

  async function load() {
    if (!agencyId) {
      setErr(t("agencyDetail.agencyIdMissing"));
      setLoading(false);
      return;
    }

    setErr(null);
    setLoading(true);

    try {
      const [agencyData, sales, managers, meetingsRes, tasksRes] = await Promise.all([
        authedFetch(`/agencies/${agencyId}`),
        authedFetch("/users?role=SALES"),
        authedFetch("/users?role=MANAGER"),
        authedFetch(`/meetings?kind=AGENCY&agencyId=${agencyId}`),
        authedFetch(`/tasks?agencyId=${agencyId}`),
      ]);

      const salesList = Array.isArray(sales) ? sales : [];
      const managerList = Array.isArray(managers) ? managers : [];

      setAgency(agencyData);
      setSalesUsers(salesList);
      setAssignableUsers([...managerList, ...salesList]);

      setMeetings(Array.isArray(meetingsRes) ? meetingsRes : meetingsRes?.items || []);
      setTasks(Array.isArray(tasksRes) ? tasksRes : tasksRes?.items || []);

      setName(agencyData.name || "");
      setContactName(agencyData.contactName || "");
      setPhone(agencyData.phone || "");
      setEmail(agencyData.email || "");
      setCity(agencyData.city || "");
      setCountry(agencyData.country || "");
      setAddress(agencyData.address || "");
      setWebsite(agencyData.website || "");
      setSource(agencyData.source || "");
      setNotesSummary(agencyData.notesSummary || "");
      setStatus(agencyData.status || "ACTIVE");
      setAssignedSalesId(agencyData.assignedSales?.id || "");
    } catch (e: any) {
      setAgency(null);
      setErr(String(e?.message || e));
    } finally {
      setLoading(false);
    }
  }

  async function saveAgency() {
    if (!agency || !canEditAgencyInfo) return;

    setErr(null);
    setSaving(true);

    try {
      const body: any = {
        name: name.trim(),
        notesSummary: notesSummary.trim() || undefined,
        status,
      };

      if (canSeeContactDetails) {
        body.contactName = contactName.trim() || undefined;
        body.phone = phone.trim() || undefined;
        body.email = email.trim() || undefined;
        body.city = city.trim() || undefined;
        body.country = country.trim() || undefined;
        body.address = address.trim() || undefined;
        body.website = website.trim() || undefined;
        body.source = source.trim() || undefined;
      }

      await authedFetch(`/agencies/${agency.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });

      if (canEditAgencyInfo) {
        await authedFetch(`/agencies/${agency.id}/assign-sales`, {
          method: "POST",
          body: JSON.stringify({
            salesId: assignedSalesId || null,
          }),
        });
      }

      await load();
      alert(t("agencyDetail.updatedAlert"));
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
    }
  }

  async function addNote() {
    if (!agency || !newNote.trim()) return;

    setSaving(true);
    setErr(null);

    try {
      await authedFetch(`/agencies/${agency.id}/notes`, {
        method: "POST",
        body: JSON.stringify({ note: newNote.trim() }),
      });

      setNewNote("");
      await load();
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
    }
  }

  async function createMeeting() {
    if (!agency || !meetingTitle.trim() || !meetingAt) return;

    setSaving(true);
    setErr(null);

    try {
      await authedFetch("/meetings", {
        method: "POST",
        body: JSON.stringify({
          kind: "AGENCY",
          agencyId: agency.id,
          assignedSalesId: agency.assignedSales?.id || undefined,
          title: meetingTitle.trim(),
          notes: meetingNotes.trim() || undefined,
          meetingAt: new Date(meetingAt).toISOString(),
        }),
      });

      setMeetingTitle("");
      setMeetingNotes("");
      setMeetingAt("");
      await load();
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
    }
  }

  async function createTask() {
    if (!agency || !taskTitle.trim()) return;

    setSaving(true);
    setErr(null);

    try {
      const finalAssignedToId = isSales ? me?.id || null : taskAssignedToId || null;

      await authedFetch("/tasks", {
        method: "POST",
        body: JSON.stringify({
          agencyId: agency.id,
          title: taskTitle.trim(),
          description: taskDescription.trim() || undefined,
          dueAt: taskDueAt ? new Date(taskDueAt).toISOString() : undefined,
          assignedToId: finalAssignedToId,
          priority: taskPriority,
        }),
      });

      setTaskTitle("");
      setTaskDescription("");
      setTaskDueAt("");
      setTaskAssignedToId("");
      setTaskPriority("MEDIUM");
      await load();
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
    }
  }

  async function updateTaskStatus(taskId: string, nextStatus: TaskStatus) {
    setSaving(true);
    setErr(null);

    try {
      await authedFetch(`/tasks/${taskId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });

      await load();
    } catch (e: any) {
      setErr(String(e?.message || e));
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    setMounted(true);
    setMe(getUser());
  }, []);

  useEffect(() => {
    if (!mounted) return;
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, agencyId]);

  const stats = useMemo(() => {
    return {
      notes: notesList.length,
      meetings: meetings.length,
      tasks: tasks.length,
      openTasks: tasks.filter(
        (task) => task.status !== "DONE" && task.status !== "CANCELLED",
      ).length,
    };
  }, [notesList.length, meetings, tasks]);

  if (!mounted) return <div>{t("common.loading")}</div>;
  if (loading) return <div className="card">{t("agencyDetail.loadingAgency")}</div>;

  if (!agency) {
    return (
      <div className="card">
        <div style={{ fontWeight: 900, marginBottom: 8 }}>
          {t("agencyDetail.notFoundTitle")}
        </div>
        <div className="muted">{err || t("agencyDetail.notFoundText")}</div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div className="flex-between" style={{ gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "grid", gap: 4 }}>
          <a href="/agencies" style={{ fontWeight: 800 }}>
            ← {t("agencyDetail.backToAgencies")}
          </a>

          <div style={{ fontSize: 28, fontWeight: 900 }}>{agency.name}</div>

          <div className="muted" style={{ fontSize: 13 }}>
            {locale === "tr" ? "Atanan" : "Assigned"}:{" "}
            {agency.assignedSales?.name || "-"}
            {agency.assignedSales?.role ? ` (${agency.assignedSales.role})` : ""}
          </div>
        </div>

        <span className={`badge ${badgeClass(agency.status)}`}>
          {safeTranslate(t, `agencyStatuses.${agency.status}`, agency.status)}
        </span>
      </div>

      {isSales && !canSeeContactDetails ? (
        <div
          className="card"
          style={{
            border: "1px solid rgba(245,158,11,.35)",
            background: "rgba(245,158,11,.08)",
          }}
        >
          {safeTranslate(
            t,
            "agencyDetail.limitedAccessNotice",
            locale === "tr"
              ? "Bu ajans size atanmadığı için iletişim bilgileri gizlenmiştir. Düzenleme yapamazsınız."
              : "Contact details are hidden because this agency is not assigned to you. You cannot edit it.",
          )}
        </div>
      ) : null}

      {err ? (
        <div
          className="card"
          style={{
            border: "1px solid rgba(239,68,68,.35)",
            background: "rgba(239,68,68,.08)",
            whiteSpace: "pre-wrap",
          }}
        >
          {err}
        </div>
      ) : null}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: 14 }}>
        <div className="card">
          <div className="muted">{t("agencyDetail.stats.notes")}</div>
          <div style={{ fontSize: 28, fontWeight: 900 }}>{stats.notes}</div>
        </div>

        <div className="card">
          <div className="muted">{t("agencyDetail.stats.meetings")}</div>
          <div style={{ fontSize: 28, fontWeight: 900 }}>{stats.meetings}</div>
        </div>

        <div className="card">
          <div className="muted">{t("agencyDetail.stats.tasks")}</div>
          <div style={{ fontSize: 28, fontWeight: 900 }}>{stats.tasks}</div>
        </div>

        <div className="card">
          <div className="muted">{t("agencyDetail.stats.openTasks")}</div>
          <div style={{ fontSize: 28, fontWeight: 900 }}>{stats.openTasks}</div>
        </div>
      </div>

      {(() => {
        const leadRows = agency.leads || [];
        const leadTotal = agency._count?.leads ?? leadRows.length;
        // Admins and managers open any lead; sales only the ones assigned to them.
        const canOpenLead = (lead: { assignedSalesId?: string | null }) =>
          isAdmin || isManager || (!!me?.id && lead.assignedSalesId === me.id);
        return (
          <div className="card" style={{ display: "grid", gap: 10 }} data-testid="agency-leads">
            <div className="flex-between" style={{ gap: 10, flexWrap: "wrap" }}>
              <div style={{ fontWeight: 900 }}>
                {t("agencyDetail.leads.title")}{" "}
                <span className="badge" style={{ marginLeft: 6 }}>
                  {t("agencyDetail.leads.count").replace("{n}", String(leadTotal))}
                </span>
              </div>
              {(isAdmin || isManager) && leadTotal > 0 ? (
                <Link href={`/leads?agencyId=${encodeURIComponent(agency.id)}`}>
                  {t("agencyDetail.leads.openList")}
                </Link>
              ) : null}
            </div>

            {leadTotal === 0 ? (
              <div className="muted">{t("agencyDetail.leads.empty")}</div>
            ) : leadRows.length === 0 ? (
              <div className="muted">{t("agencyDetail.leads.hidden")}</div>
            ) : (
              <div style={{ maxHeight: 320, overflow: "auto" }}>
                <table>
                  <tbody>
                    {leadRows.map((lead) => (
                      <tr key={lead.id}>
                        <td style={{ fontWeight: 700 }}>
                          {canOpenLead(lead) ? (
                            <Link href={`/leads/${lead.id}`}>{lead.fullName}</Link>
                          ) : (
                            lead.fullName
                          )}
                        </td>
                        <td>
                          <span className="badge">
                            {safeTranslate(t, `leadStatuses.${lead.status}`, lead.status)}
                          </span>
                        </td>
                        <td className="muted" style={{ fontSize: 12 }}>
                          {formatDateTime(lead.createdAt, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {leadTotal > leadRows.length && leadRows.length > 0 ? (
              <div className="muted" style={{ fontSize: 12 }}>
                {t("agencyDetail.leads.more").replace("{n}", String(leadRows.length))}
              </div>
            ) : null}
          </div>
        );
      })()}

      <div className="card" style={{ display: "grid", gap: 12 }}>
        <div style={{ fontWeight: 900 }}>{t("agencyDetail.agencyInfo")}</div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 10 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("agencies.fields.name")} disabled={!canEditAgencyInfo} />

          <input value={canSeeContactDetails ? contactName || "" : hiddenText()} onChange={(e) => setContactName(e.target.value)} placeholder={t("agencies.fields.contactName")} disabled={!canEditAgencyInfo || !canSeeContactDetails} />

          <input value={canSeeContactDetails ? phone || "" : hiddenText()} onChange={(e) => setPhone(e.target.value)} placeholder={t("agencies.fields.phone")} disabled={!canEditAgencyInfo || !canSeeContactDetails} />

          <input value={canSeeContactDetails ? email || "" : hiddenText()} onChange={(e) => setEmail(e.target.value)} placeholder={t("agencies.fields.email")} disabled={!canEditAgencyInfo || !canSeeContactDetails} />

          <input value={canSeeContactDetails ? city || "" : hiddenText()} onChange={(e) => setCity(e.target.value)} placeholder={t("agencies.fields.city")} disabled={!canEditAgencyInfo || !canSeeContactDetails} />

          <input value={canSeeContactDetails ? country || "" : hiddenText()} onChange={(e) => setCountry(e.target.value)} placeholder={t("agencies.fields.country")} disabled={!canEditAgencyInfo || !canSeeContactDetails} />

          <input value={canSeeContactDetails ? website || "" : hiddenText()} onChange={(e) => setWebsite(e.target.value)} placeholder={t("agencies.fields.website")} disabled={!canEditAgencyInfo || !canSeeContactDetails} />

          <input value={canSeeContactDetails ? source || "" : hiddenText()} onChange={(e) => setSource(e.target.value)} placeholder={t("agencies.fields.source")} disabled={!canEditAgencyInfo || !canSeeContactDetails} />

          <select value={status} onChange={(e) => setStatus(e.target.value as AgencyStatus)} disabled={!canEditAgencyInfo}>
            {AGENCY_STATUS_OPTIONS.map((s) => (
              <option key={s} value={s}>
                {safeTranslate(t, `agencyStatuses.${s}`, s)}
              </option>
            ))}
          </select>

          <input value={canSeeContactDetails ? address || "" : hiddenText()} onChange={(e) => setAddress(e.target.value)} placeholder={t("agencies.fields.address")} disabled={!canEditAgencyInfo || !canSeeContactDetails} />

          <select
            value={assignedSalesId}
            onChange={(e) => setAssignedSalesId(e.target.value)}
            disabled={!canEditAgencyInfo}
          >
            <option value="">
              {locale === "tr" ? "Atanacak kullanıcı seç" : "Select assigned user"}
            </option>

            {assignableUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} ({u.role})
              </option>
            ))}
          </select>
        </div>

        <textarea
          value={notesSummary}
          onChange={(e) => setNotesSummary(e.target.value)}
          placeholder={t("agencyDetail.summaryNote")}
          disabled={!canEditAgencyInfo}
        />

        {canEditAgencyInfo ? (
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <button className="primary" onClick={saveAgency} disabled={saving || !name.trim()}>
              {saving ? t("agencies.saving") : t("agencyDetail.saveAgency")}
            </button>
          </div>
        ) : null}
      </div>

      <div className="card" style={{ display: "grid", gap: 12 }}>
        <div className="flex-between" style={{ gap: 10, flexWrap: "wrap" }}>
          <div style={{ fontWeight: 900 }}>
            {locale === "tr" ? "Temsilci geçmişi" : "Representative history"}
          </div>
          <span className="muted" style={{ fontSize: 13 }}>
            {(agency.salesHistory || []).length}{" "}
            {locale === "tr" ? "kayıt" : "records"}
          </span>
        </div>

        {(agency.salesHistory || []).length > 0 ? (
          <div style={{ display: "grid", gap: 8 }}>
            {(agency.salesHistory || []).map((row) => (
              <div
                key={row.id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) auto",
                  gap: 10,
                  alignItems: "center",
                  border: "1px solid var(--stroke)",
                  borderRadius: 10,
                  background: "var(--surface-2)",
                  padding: 12,
                }}
              >
                <div style={{ display: "grid", gap: 4, minWidth: 0 }}>
                  <div style={{ fontWeight: 850, overflowWrap: "anywhere" }}>
                    {userLabel(row.previousSales, locale, {
                      name: row.previousSalesName,
                      role: row.previousSalesRole,
                    })}{" "}
                    →{" "}
                    {userLabel(row.newSales, locale, {
                      name: row.newSalesName,
                      role: row.newSalesRole,
                    })}
                  </div>
                  <div className="muted" style={{ fontSize: 13 }}>
                    {locale === "tr" ? "Değiştiren" : "Changed by"}:{" "}
                    {userLabel(row.changedBy, locale, {
                      name: row.changedByName,
                      role: row.changedByRole,
                    })}
                  </div>
                </div>
                <div className="muted" style={{ fontSize: 12, textAlign: "right" }}>
                  {formatDateTime(row.createdAt, locale)}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div
            className="muted"
            style={{
              border: "1px dashed var(--stroke)",
              borderRadius: 10,
              background: "var(--surface-2)",
              padding: 12,
            }}
          >
            {locale === "tr"
              ? "Henüz temsilci değişikliği kaydı yok."
              : "No representative changes have been recorded yet."}
          </div>
        )}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, alignItems: "start" }}>
        <div className="card" style={{ display: "grid", gap: 12 }}>
          <div style={{ fontWeight: 900 }}>{t("agencyDetail.notesTitle")}</div>

          {canNote ? (
            <div style={{ display: "grid", gap: 10 }}>
              <textarea value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder={t("agencyDetail.addNotePlaceholder")} />
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button className="primary" onClick={addNote} disabled={saving || !newNote.trim()}>
                  {t("agencyDetail.addNote")}
                </button>
              </div>
            </div>
          ) : null}

          <div style={{ display: "grid", gap: 10 }}>
            {notesList.length === 0 ? (
              <div className="muted">{t("agencyDetail.noNotes")}</div>
            ) : (
              notesList.map((n) => (
                <div key={n.id} style={{ border: "1px solid var(--stroke)", borderRadius: 12, padding: 12, background: "var(--surface-2)" }}>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                    {n.createdBy?.name || "-"} •{" "}
                    {new Date(n.createdAt).toLocaleString(locale === "tr" ? "tr-TR" : "en-US")}
                  </div>
                  <div>{n.note}</div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="card" style={{ display: "grid", gap: 12 }}>
          <div style={{ fontWeight: 900 }}>{t("agencyDetail.meetingsTitle")}</div>

          {canNote ? (
            <div style={{ display: "grid", gap: 10 }}>
              <input value={meetingTitle} onChange={(e) => setMeetingTitle(e.target.value)} placeholder={t("agencyDetail.meetingFields.title")} />
              <input type="datetime-local" value={meetingAt} onChange={(e) => setMeetingAt(e.target.value)} />
              <textarea value={meetingNotes} onChange={(e) => setMeetingNotes(e.target.value)} placeholder={t("agencyDetail.meetingFields.notes")} />
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button className="primary" onClick={createMeeting} disabled={saving || !meetingTitle.trim() || !meetingAt}>
                  {t("agencyDetail.addMeeting")}
                </button>
              </div>
            </div>
          ) : null}

          <div style={{ display: "grid", gap: 10 }}>
            {meetings.length === 0 ? (
              <div className="muted">{t("agencyDetail.noMeetings")}</div>
            ) : (
              meetings.map((m) => (
                <div key={m.id} style={{ border: "1px solid var(--stroke)", borderRadius: 12, padding: 12, background: "var(--surface-2)", display: "grid", gap: 6 }}>
                  <Link href={`/meetings/${m.id}?kind=AGENCY`} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 800, color: "inherit", textDecoration: "none" }}>
                    {m.title}
                  </Link>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {new Date(m.meetingAt).toLocaleString(locale === "tr" ? "tr-TR" : "en-US")} • {m.createdBy?.name || "-"}
                  </div>
                  <div style={{ fontSize: 13 }}>{m.notes || "-"}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="card" style={{ display: "grid", gap: 12 }}>
        <div style={{ fontWeight: 900 }}>{t("agencyDetail.tasksTitle")}</div>

        {canCreateTask ? (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 180px 180px 140px auto", gap: 10 }}>
            <input value={taskTitle} onChange={(e) => setTaskTitle(e.target.value)} placeholder={t("agencyDetail.taskFields.title")} />
            <input value={taskDescription} onChange={(e) => setTaskDescription(e.target.value)} placeholder={t("agencyDetail.taskFields.description")} />
            <input type="datetime-local" value={taskDueAt} onChange={(e) => setTaskDueAt(e.target.value)} />

            <select value={taskAssignedToId} onChange={(e) => setTaskAssignedToId(e.target.value)}>
              <option value="">{t("agencies.fields.selectSales")}</option>
              {isSales ? (
                <option value={me?.id || ""}>{me?.name || "-"}</option>
              ) : (
                salesUsers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))
              )}
            </select>

            <select value={taskPriority} onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}>
              {TASK_PRIORITY_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {safeTranslate(t, `taskPriorities.${p}`, p)}
                </option>
              ))}
            </select>

            <button className="primary" onClick={createTask} disabled={saving || !taskTitle.trim()}>
              {t("agencyDetail.addTask")}
            </button>
          </div>
        ) : null}

        <div style={{ display: "grid", gap: 10 }}>
          {tasks.length === 0 ? (
            <div className="muted">{t("agencyDetail.noTasks")}</div>
          ) : (
            tasks.map((task) => (
              <div key={task.id} style={{ border: "1px solid var(--stroke)", borderRadius: 12, padding: 12, background: "var(--surface-2)", display: "grid", gap: 8 }}>
                <div className="flex-between" style={{ gap: 10, flexWrap: "wrap" }}>
                  <div style={{ display: "grid", gap: 4 }}>
                    <Link href={`/tasks/${task.id}`} target="_blank" rel="noopener noreferrer" style={{ fontWeight: 800, color: "inherit", textDecoration: "none" }}>
                      {task.title}
                    </Link>
                    <div className="muted" style={{ fontSize: 12 }}>
                      {task.assignedTo?.name || t("agencyDetail.unassigned")} •{" "}
                      {task.dueAt
                        ? new Date(task.dueAt).toLocaleString(locale === "tr" ? "tr-TR" : "en-US")
                        : t("agencyDetail.noDate")}
                    </div>
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <span className={`badge ${badgeClass(task.status)}`}>
                      {safeTranslate(t, `taskStatuses.${task.status}`, task.status)}
                    </span>
                    <span className="badge">
                      {safeTranslate(t, `taskPriorities.${task.priority}`, task.priority)}
                    </span>
                  </div>
                </div>

                {task.description ? <div style={{ fontSize: 13 }}>{task.description}</div> : null}

                {canUpdateTaskStatus ? (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {TASK_STATUS_OPTIONS.map((s) => (
                      <button key={s} onClick={() => updateTaskStatus(task.id, s)} disabled={saving || task.status === s}>
                        {safeTranslate(t, `taskStatuses.${s}`, s)}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

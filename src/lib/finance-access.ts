export type FinanceUser = {
  role?: string;
  originalRole?: string;
  isPreview?: boolean;
  financeReportsEnabled?: boolean;
};

export type FinanceAudience = "finance" | "sales" | "reports";

export function canAccessFinance(user: FinanceUser | null, audience: FinanceAudience = "finance") {
  if (!user || user.isPreview || user.originalRole === "PREVIEW") return false;
  if (audience === "sales") return ["SALES", "ADMIN", "MANAGER"].includes(user.role ?? "");
  if (user.role === "ADMIN" || user.role === "ACCOUNTING") return true;
  return audience === "reports" && user.role === "MANAGER" && user.financeReportsEnabled === true;
}

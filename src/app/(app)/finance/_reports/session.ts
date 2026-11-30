import { getAccessToken, getAuthSessionVersion, getUser } from "@/lib/auth";
import { canAccessFinance, type FinanceAudience } from "@/lib/finance-access";

export function reportSessionGuard(audience: FinanceAudience = "finance") {
  const user = getUser(),
    version = getAuthSessionVersion();
  return () => {
    const current = getUser();
    return (
      !!user &&
      !!current &&
      user.id === current.id &&
      user.role === current.role &&
      version === getAuthSessionVersion() &&
      !!getAccessToken() &&
      canAccessFinance(current, audience)
    );
  };
}

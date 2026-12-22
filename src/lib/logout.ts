import { API } from "./api";
import { clearSession, getRefreshToken } from "./auth";

export async function logout() {
  const token = getRefreshToken();
  clearSession();
  try {
    if (token) {
      const result = await fetch(API + "/auth/logout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refreshToken: token }),
        cache: "no-store",
        keepalive: true,
        signal: AbortSignal.timeout(8000),
      });
      if (!result.ok && result.status !== 401) throw new Error("Logout failed");
    }
  } catch {
    window.alert("Bu cihazdan çıkış yapıldı. Sunucudaki oturumun kapandığı doğrulanamadı.");
  } finally {
    window.location.replace("/");
  }
}

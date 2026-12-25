export interface RoleScanProfile { id: string; name: string; keywords: string[]; seedPaths: string[]; includePaths: string[]; excludePaths: string[] }

const KEY = "mapper.role-scan-profiles";
export const BUILTIN_ROLE_PROFILES: RoleScanProfile[] = [
  { id: "role-admin", name: "Admin", keywords: ["admin", "manage", "settings", "users"], seedPaths: ["/admin", "/dashboard", "/api/admin"], includePaths: [], excludePaths: [] },
  { id: "role-user", name: "User", keywords: ["user", "profile", "account", "settings"], seedPaths: ["/user", "/profile", "/account", "/api/user"], includePaths: [], excludePaths: [] },
  { id: "role-manager", name: "Manager", keywords: ["manager", "team", "reports", "dashboard"], seedPaths: ["/manager", "/team", "/reports", "/api/manager"], includePaths: [], excludePaths: [] },
];

export function loadRoleProfiles(): RoleScanProfile[] {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((p): p is RoleScanProfile => {
      if (typeof p !== "object" || p === null) return false;
      const profile = p as Partial<RoleScanProfile>;
      return typeof profile.id === "string" && typeof profile.name === "string" &&
        Array.isArray(profile.keywords) && profile.keywords.every((value) => typeof value === "string") &&
        Array.isArray(profile.seedPaths) && profile.seedPaths.every((value) => typeof value === "string") &&
        Array.isArray(profile.includePaths) && profile.includePaths.every((value) => typeof value === "string") &&
        Array.isArray(profile.excludePaths) && profile.excludePaths.every((value) => typeof value === "string");
    }) : [];
  } catch { return []; }
}

export function saveRoleProfile(profile: RoleScanProfile): RoleScanProfile[] {
  const next = [...loadRoleProfiles().filter((entry) => entry.id !== profile.id), profile];
  try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* Local storage can be unavailable. */ }
  return next;
}

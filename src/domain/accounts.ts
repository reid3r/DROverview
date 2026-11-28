import type { Role, Workspace } from "./types";

/**
 * Demo accounts. Every person has an email login; all demo accounts share the password below.
 * This is a static demo with no server, so this is not real authentication (see docs/SECURITY.md).
 */
export const DEMO_PASSWORD = "demo";

const slug = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "").slice(0, 18);

export function accounts(ws: Workspace): { email: string; name: string; role: Role }[] {
  const firm = [...ws.employees]
    .filter((e) => e.active)
    .sort((a, b) => Number(!!b.isOwner) - Number(!!a.isOwner))
    .map((e) => ({
      email: `${slug(e.name.split(" ")[0])}@demofirm.example`,
      name: e.name,
      role: (e.isOwner ? { kind: "manager", employeeId: e.id } : { kind: "staff", employeeId: e.id }) as Role,
    }));
  const clients = ws.clients
    .filter((c) => c.status === "active")
    .map((c) => ({ email: `${slug(c.name.replace(/\b(family|household|inc|llc|pllc)\b\.?/gi, ""))}@client.example`, name: c.name, role: { kind: "client", clientId: c.id } as Role }));
  return [...firm, ...clients];
}

export function signInCheck(ws: Workspace, email: string, password: string): Role | null {
  const a = accounts(ws).find((x) => x.email === email.trim().toLowerCase());
  return a && password === DEMO_PASSWORD ? a.role : null;
}

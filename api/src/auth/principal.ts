import type { AuthUser } from "../domain/types";

interface Claim {
  typ?: string;
  val?: string;
}

interface ClientPrincipal {
  userId?: string;
  userDetails?: string;
  userRoles?: string[];
  claims?: Claim[];
  identityProvider?: string;
}

function claimValue(claims: Claim[], types: string[]): string {
  for (const claim of claims) {
    const typ = (claim.typ ?? "").toLowerCase();
    for (const type of types) {
      const needle = type.toLowerCase();
      if (typ === needle || typ.endsWith("/" + needle) || typ.endsWith(needle)) {
        if (claim.val) return claim.val;
      }
    }
  }
  return "";
}

/** SWA が付与する x-ms-client-principal（Base64 JSON）をユーザーに変換する。未ログインは null。 */
export function parseClientPrincipal(header: string | null | undefined): AuthUser | null {
  if (!header) return null;
  let data: ClientPrincipal;
  try {
    data = JSON.parse(Buffer.from(header, "base64").toString("utf8")) as ClientPrincipal;
  } catch {
    return null;
  }
  const roles = Array.isArray(data.userRoles) ? data.userRoles : [];
  if (!roles.includes("authenticated")) return null;
  const id = String(data.userId ?? "").trim();
  if (!id) return null;
  const claims = Array.isArray(data.claims) ? data.claims : [];
  const email = (
    claimValue(claims, ["email", "preferred_username", "upn", "unique_name"]) ||
    data.userDetails ||
    ""
  ).trim();
  const name = (claimValue(claims, ["name"]) || (email.includes("@") ? email.split("@")[0] : email) || "ユーザー").trim();
  return {
    id,
    email,
    name: name || "ユーザー",
    roles,
  };
}

export function encodePrincipal(user: AuthUser): string {
  return Buffer.from(
    JSON.stringify({
      identityProvider: "aad",
      userId: user.id,
      userDetails: user.email,
      userRoles: user.roles.includes("authenticated") ? user.roles : [...user.roles, "authenticated"],
      claims: [
        { typ: "name", val: user.name },
        { typ: "email", val: user.email },
      ],
    }),
  ).toString("base64");
}

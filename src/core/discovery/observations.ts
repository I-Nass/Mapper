export interface CookieAttributeObservation {
  route: string;
  name: string;
  domain: string | null;
  path: string | null;
  sameSite: string | null;
  maxAge: string | null;
  expires: string | null;
  secure: boolean;
  httpOnly: boolean;
  partitioned: boolean;
  source: "Set-Cookie response header";
  valueStored: false;
}

export function parseCookieAttributes(
  setCookie: string | string[] | undefined,
  route: string,
): CookieAttributeObservation[] {
  if (setCookie === undefined) return [];
  const lines = Array.isArray(setCookie) ? setCookie : [setCookie];
  const output: CookieAttributeObservation[] = [];
  for (const line of lines) {
    const parts = line.split(";").map((part) => part.trim());
    const first = parts.shift() ?? "";
    const equals = first.indexOf("=");
    const name = (equals < 0 ? first : first.slice(0, equals)).trim();
    if (!name || name.length > 200) continue;
    const attributes = new Map<string, string | null>();
    for (const part of parts) {
      if (!part) continue;
      const index = part.indexOf("=");
      const key = (index < 0 ? part : part.slice(0, index)).trim().toLowerCase();
      if (!attributes.has(key)) attributes.set(key, index < 0 ? null : part.slice(index + 1).trim());
    }
    output.push({
      route,
      name,
      domain: attributes.get("domain") ?? null,
      path: attributes.get("path") ?? null,
      sameSite: attributes.get("samesite") ?? null,
      maxAge: attributes.get("max-age") ?? null,
      expires: attributes.get("expires") ?? null,
      secure: attributes.has("secure"),
      httpOnly: attributes.has("httponly"),
      partitioned: attributes.has("partitioned"),
      source: "Set-Cookie response header",
      valueStored: false,
    });
  }
  return output;
}

export interface ClientHintObservation {
  userAgent: string;
  accept: string;
  clientHintsSent: Array<{ name: string; value: string }>;
  note: string;
}

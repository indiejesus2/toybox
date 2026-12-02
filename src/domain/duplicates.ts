import type { ItemStatus } from "@/domain/permissions";

const ASIN_PATTERNS = [/\/dp\/([A-Za-z0-9]{10})(?:[/?#]|$)/, /\/gp\/product\/([A-Za-z0-9]{10})(?:[/?#]|$)/, /\/gp\/aw\/d\/([A-Za-z0-9]{10})(?:[/?#]|$)/];

export function normalizeProductUrl(raw: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;

  const host = parsed.hostname.toLowerCase().replace(/^(www\.|smile\.)/, "");
  // amazon.com, amazon.de, amazon.co.uk, amazon.com.au, …
  if (/^amazon\.(co\.|com\.)?[a-z]+$/.test(host)) {
    for (const pattern of ASIN_PATTERNS) {
      const m = pattern.exec(parsed.pathname);
      if (m) return `amazon:${m[1].toUpperCase()}`;
    }
  }
  return `${host}${parsed.pathname}`.replace(/\/$/, "");
}

function tokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

export function namesMatch(a: string, b: string): boolean {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.length === 0 || tb.length === 0) return false;
  if (ta.join(" ") === tb.join(" ")) return true;

  const sa = new Set(ta);
  const sb = new Set(tb);
  let shared = 0;
  for (const t of sa) if (sb.has(t)) shared++;
  const union = sa.size + sb.size - shared;
  if (shared / union >= 0.6) return true;

  const [short, long] = sa.size <= sb.size ? [sa, sb] : [sb, sa];
  return short.size >= 2 && [...short].every((t) => long.has(t));
}

export interface ExistingItem {
  id: string;
  childId: string;
  childName: string;
  name: string;
  urlKey: string | null;
  status: ItemStatus;
  fromName: string | null;
}

export interface Candidate {
  childId: string;
  name: string;
  urlKey: string | null;
}

export type DuplicateMatch =
  | { kind: "visible"; item: ExistingItem; sameChild: boolean }
  | { kind: "hidden" };

export function findDuplicates(
  c: Candidate,
  items: ExistingItem[],
  canSee: (childId: string) => boolean,
  excludeItemId?: string,
): DuplicateMatch[] {
  const matches: DuplicateMatch[] = [];
  let hidden = false;
  for (const item of items) {
    if (item.id === excludeItemId) continue;
    const matched = namesMatch(c.name, item.name) || (c.urlKey !== null && item.urlKey !== null && c.urlKey === item.urlKey);
    if (!matched) continue;
    if (canSee(item.childId)) {
      matches.push({ kind: "visible", item, sameChild: item.childId === c.childId });
    } else {
      hidden = true;
    }
  }
  if (hidden) matches.push({ kind: "hidden" });
  return matches;
}

export function describeDuplicate(m: DuplicateMatch): string {
  if (m.kind === "hidden") return "Someone in this family already has something similar.";
  const { item, sameChild } = m;
  if (item.status === "HAS") return `${item.childName} already has “${item.name}”.`;
  const who = item.fromName ?? "Someone";
  return sameChild
    ? `${who} is already planning “${item.name}”.`
    : `${who} is already planning “${item.name}” for ${item.childName}.`;
}

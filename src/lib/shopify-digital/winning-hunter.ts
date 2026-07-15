const API_URL = "https://app.winninghunter.com/api/v1/adlibrary";
const DISCLAIMER = "Evidence score only. WinningHunter metrics are directional and do not verify sales or profit.";

type Json = Record<string, unknown>;

export interface WinningHunterAd {
  id: string;
  pageName: string;
  productName: string | null;
  adText: string | null;
  adSnapshotUrl: string | null;
  landingPageUrl: string | null;
  mediaType: string | null;
  startedAt: string | null;
  lastSeenAt: string | null;
  active: boolean | null;
  duplicateCount: number | null;
  reach: number | null;
  adRank: number | null;
  pageActiveAds: number | null;
  price: number | null;
  monthlyVisits: number | null;
  estimatedMonthlyRevenue: number | null;
}

export interface WinningHunterSearchOptions {
  keyword?: string;
  country?: string;
  mediaType?: "" | "images" | "videos" | "carousel" | "dco";
  limit?: number;
  page?: number;
  scroll?: string | null;
}

export interface WinningHunterSearchResult {
  ads: WinningHunterAd[];
  total: number | null;
  nextCursor: string | null;
  creditsRemaining: number | null;
}

export interface EvidenceSignal {
  key: string;
  label: string;
  points: number;
  maxPoints: number;
  value: string;
}

export interface ProductOpportunity {
  key: string;
  pageName: string;
  productName: string;
  landingPageUrl: string | null;
  evidenceScore: number;
  confidence: number;
  observedAds: number;
  signals: EvidenceSignal[];
  warnings: string[];
  ads: WinningHunterAd[];
}

export class WinningHunterError extends Error {
  readonly code: "not_configured" | "authentication" | "upgrade_required" | "rate_limited" | "timeout" | "upstream";

  constructor(
    code: "not_configured" | "authentication" | "upgrade_required" | "rate_limited" | "timeout" | "upstream",
    message: string,
  ) {
    super(message);
    this.code = code;
    this.name = "WinningHunterError";
  }
}

function read(row: Json, ...paths: string[]): unknown {
  for (const path of paths) {
    let value: unknown = row;
    for (const part of path.split(".")) value = value && typeof value === "object" ? (value as Json)[part] : undefined;
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return null;
}

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : v != null && typeof v !== "object" ? String(v) : null);
const number = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "string" ? Number(v.replace(/[^0-9.-]/g, "")) : Number(v);
  return Number.isFinite(n) ? n : null;
};
const boolean = (v: unknown): boolean | null => {
  if (typeof v === "boolean") return v;
  if ([1, "1", "true", "active"].includes(v as never)) return true;
  if ([0, "0", "false", "inactive"].includes(v as never)) return false;
  return null;
};
const date = (v: unknown): string | null => {
  if (v == null || v === "") return null;
  const d = typeof v === "number" ? new Date(v < 1e12 ? v * 1000 : v) : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
};

export function normalizeWinningHunterAd(row: Json): WinningHunterAd {
  return {
    id: text(read(row, "id", "ad_id", "library_id")) || "unknown",
    pageName: text(read(row, "page_name", "page.name", "brand_name")) || "Unknown advertiser",
    productName: text(read(row, "product_name", "product.title", "shopify_product_title")),
    adText: text(read(row, "ad_creative_body", "ad_text", "body", "copy")),
    adSnapshotUrl: text(read(row, "ad_snapshot_url", "ad_library_url", "snapshot_url")),
    landingPageUrl: text(read(row, "landing_page_url", "landing_url", "product_url", "link_url")),
    mediaType: text(read(row, "media_type", "display_format", "format")),
    startedAt: date(read(row, "started", "started_at", "ad_created_at")),
    lastSeenAt: date(read(row, "last_seen", "updated_at", "last_seen_at")),
    active: boolean(read(row, "active", "is_active", "active_status", "status")),
    duplicateCount: number(read(row, "duplicates", "duplicate_count", "adsetamount", "total_duplicates")),
    reach: number(read(row, "reach", "estimated_reach", "total_reach", "eu_total_reach")),
    adRank: number(read(row, "ad_rank", "rank", "ranking_position")),
    pageActiveAds: number(read(row, "total_active_ads_on_page", "page_active_ads", "active_ads")),
    price: number(read(row, "product_price", "price", "product.price")),
    monthlyVisits: number(read(row, "monthly_visits", "store_traffic.monthly_visits")),
    estimatedMonthlyRevenue: number(read(row, "estimated_monthly_revenue", "monthly_revenue", "store_traffic.monthly_revenue")),
  };
}

export function buildWinningHunterUrl(opts: WinningHunterSearchOptions = {}): string {
  const params = new URLSearchParams({
    keyword: (opts.keyword || "digital").trim(), searchkeyword: "All", countries: opts.country || "US",
    sorting: "longestrunning", sortdirection: "desc", page: String(Math.max(0, opts.page || 0)),
    min: "", max: "", from: "", to: "", mediafilter: opts.mediaType || "", scroll: opts.scroll || "",
    scaling: "", niches: "", fromlastseen: "", tolastseen: "", activestatus: "true",
    website: "SH", languages: "All", pagetypefilter: "", apps: "All", themes: "All",
    limit: String(Math.min(50, Math.max(1, opts.limit || 20))),
  });
  return `${API_URL}?${params.toString()}`;
}

export async function searchWinningHunterAds(
  opts: WinningHunterSearchOptions = {},
  deps: { apiKey?: string; fetch?: typeof fetch } = {},
): Promise<WinningHunterSearchResult> {
  const apiKey = deps.apiKey || process.env.WINNINGHUNTER_API_KEY || process.env.WINNING_HUNTER_API_KEY;
  if (!apiKey) throw new WinningHunterError("not_configured", "WinningHunter API key is not configured.");
  let response: Response;
  try {
    response = await (deps.fetch || fetch)(buildWinningHunterUrl(opts), {
      headers: { Accept: "application/json", "X-API-Key": apiKey },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name);
    throw new WinningHunterError(timedOut ? "timeout" : "upstream", timedOut ? "WinningHunter timed out." : "WinningHunter request failed.");
  }
  if (response.status === 401 || response.status === 403) throw new WinningHunterError("authentication", "WinningHunter rejected the API key.");
  if (response.status === 429) throw new WinningHunterError("rate_limited", "WinningHunter rate limit reached.");
  if (!response.ok) throw new WinningHunterError("upstream", `WinningHunter returned HTTP ${response.status}.`);
  const payload = (await response.json().catch(() => null)) as Json | null;
  if (!payload) throw new WinningHunterError("upstream", "WinningHunter returned invalid JSON.");
  if (payload.upgrade) throw new WinningHunterError("upgrade_required", `WinningHunter plan upgrade required: ${String(payload.upgrade)}.`);
  if (payload.error === "logged_out" || payload.message === "need_account") throw new WinningHunterError("authentication", "WinningHunter account access is required.");
  if (payload.success === false) throw new WinningHunterError("upstream", "WinningHunter did not return search results.");
  const rows = Array.isArray(payload.data) ? payload.data : [];
  return {
    ads: rows.filter((v): v is Json => !!v && typeof v === "object").map(normalizeWinningHunterAd).map((ad) => ({ ...ad, active: ad.active ?? true })),
    total: number(payload.total),
    nextCursor: text(payload.scroll),
    creditsRemaining: number(read(payload, "credits_remaining", "remaining_credits", "credits.remaining")),
  };
}

function scale(value: number | null, bands: Array<[number, number]>): number {
  if (value == null) return 0;
  return bands.find(([min]) => value >= min)?.[1] ?? 0;
}

export function scoreWinningHunterAd(ad: WinningHunterAd, now = new Date()): { score: number; confidence: number; signals: EvidenceSignal[]; warnings: string[] } {
  const days = ad.startedAt ? Math.max(0, Math.floor((now.getTime() - new Date(ad.startedAt).getTime()) / 86_400_000)) : null;
  const clarity = (ad.productName ? 4 : 0) + (ad.price != null ? 3 : 0) + (ad.landingPageUrl ? 3 : 0);
  const signals: EvidenceSignal[] = [
    { key: "longevity", label: "Days running", points: scale(days, [[90, 25], [45, 20], [21, 15], [7, 8], [0, 3]]), maxPoints: 25, value: days == null ? "Unavailable" : String(days) },
    { key: "active", label: "Currently active", points: ad.active === true ? 10 : 0, maxPoints: 10, value: ad.active == null ? "Unavailable" : ad.active ? "Yes" : "No" },
    { key: "duplicates", label: "Creative duplication", points: scale(ad.duplicateCount, [[10, 15], [5, 12], [3, 8], [2, 5], [1, 2]]), maxPoints: 15, value: ad.duplicateCount == null ? "Unavailable" : String(ad.duplicateCount) },
    { key: "reach", label: "Reach", points: scale(ad.reach, [[100000, 15], [25000, 12], [5000, 8], [1000, 4]]), maxPoints: 15, value: ad.reach == null ? "Unavailable" : String(ad.reach) },
    { key: "rank", label: "Ad rank", points: ad.adRank == null ? 0 : ad.adRank <= 1 ? 10 : ad.adRank <= 3 ? 8 : ad.adRank <= 10 ? 5 : 2, maxPoints: 10, value: ad.adRank == null ? "Unavailable" : `#${ad.adRank}` },
    { key: "page_ads", label: "Active ads on page", points: scale(ad.pageActiveAds, [[20, 10], [10, 8], [5, 5], [1, 2]]), maxPoints: 10, value: ad.pageActiveAds == null ? "Unavailable" : String(ad.pageActiveAds) },
    { key: "clarity", label: "Offer clarity", points: clarity, maxPoints: 10, value: `${clarity}/10` },
    { key: "traffic", label: "Store traction estimate", points: ad.monthlyVisits || ad.estimatedMonthlyRevenue ? 5 : 0, maxPoints: 5, value: ad.monthlyVisits || ad.estimatedMonthlyRevenue ? "Available" : "Unavailable" },
  ];
  const confidenceFields = [ad.startedAt, ad.active, ad.duplicateCount, ad.reach, ad.adRank, ad.pageActiveAds, ad.price, ad.landingPageUrl];
  const warnings = [DISCLAIMER];
  if (ad.estimatedMonthlyRevenue != null) warnings.push("Revenue is a third-party estimate, not verified store revenue.");
  return { score: signals.reduce((sum, s) => sum + s.points, 0), confidence: Math.round(confidenceFields.filter((v) => v !== null).length / confidenceFields.length * 100), signals, warnings };
}

function productKey(ad: WinningHunterAd): string {
  if (ad.landingPageUrl) try { const u = new URL(ad.landingPageUrl); return `url:${u.hostname.toLowerCase()}${u.pathname.replace(/\/$/, "").toLowerCase()}`; } catch { /* fall through */ }
  return `name:${ad.pageName}|${ad.productName || ad.id}`.toLowerCase();
}

export function rankProductOpportunities(ads: WinningHunterAd[], now = new Date()): ProductOpportunity[] {
  const groups = new Map<string, WinningHunterAd[]>();
  for (const ad of ads) groups.set(productKey(ad), [...(groups.get(productKey(ad)) || []), ad]);
  return [...groups.entries()].map(([key, evidence]) => {
    const ranked = evidence.map((ad) => ({ ad, scored: scoreWinningHunterAd(ad, now) })).sort((a, b) => b.scored.score - a.scored.score);
    const best = ranked[0];
    const boost = Math.min(8, (evidence.length - 1) * 2);
    return { key, pageName: best.ad.pageName, productName: best.ad.productName || "Untitled digital product", landingPageUrl: best.ad.landingPageUrl, evidenceScore: Math.min(100, best.scored.score + boost), confidence: Math.min(100, best.scored.confidence + boost), observedAds: evidence.length, signals: best.scored.signals, warnings: best.scored.warnings, ads: ranked.map((r) => r.ad) };
  }).sort((a, b) => b.evidenceScore - a.evidenceScore || b.confidence - a.confidence);
}

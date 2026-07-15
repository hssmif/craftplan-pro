import { NextRequest, NextResponse } from "next/server";
import { rankProductOpportunities, searchWinningHunterAds, WinningHunterError } from "@/lib/shopify-digital/winning-hunter";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MEDIA = new Set(["", "images", "videos", "carousel", "dco"]);

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const keyword = String(body?.keyword || "digital").trim().slice(0, 100) || "digital";
    const country = String(body?.country || "US").trim().toUpperCase();
    if (country !== "ALL" && !/^[A-Z]{2}$/.test(country)) return NextResponse.json({ error: "Country must be a two-letter code or ALL." }, { status: 400 });
    const mediaType = MEDIA.has(String(body?.mediaType || "")) ? String(body?.mediaType || "") as "" | "images" | "videos" | "carousel" | "dco" : "";
    const limit = Math.min(50, Math.max(1, Number(body?.limit) || 20));
    const page = Math.max(0, Number(body?.page) || 0);
    const scroll = body?.scroll ? String(body.scroll).slice(0, 2048) : null;
    const result = await searchWinningHunterAds({ keyword, country: country === "ALL" ? "All" : country, mediaType, limit, page, scroll });
    return NextResponse.json({
      success: true,
      source: "winning_hunter_meta",
      query: { keyword, country, mediaType, limit, page },
      evidenceCount: result.ads.length,
      total: result.total,
      nextCursor: result.nextCursor,
      creditsRemaining: result.creditsRemaining,
      opportunities: rankProductOpportunities(result.ads),
      disclaimer: "Evidence scores are directional. They do not prove sales, profit, or future demand.",
    });
  } catch (error) {
    const known = error instanceof WinningHunterError ? error : new WinningHunterError("upstream", "Product discovery failed.");
    const status = known.code === "not_configured" ? 503 : known.code === "authentication" ? 401 : known.code === "upgrade_required" ? 403 : known.code === "rate_limited" ? 429 : known.code === "timeout" ? 504 : 502;
    return NextResponse.json({ error: known.message, code: known.code }, { status });
  }
}

import assert from "node:assert/strict";
import test from "node:test";
const winningHunterModuleUrl = new URL(
  "../src/lib/shopify-digital/winning-hunter.ts",
  import.meta.url,
).href;
const {
  buildWinningHunterUrl,
  normalizeWinningHunterAd,
  rankProductOpportunities,
  scoreWinningHunterAd,
  searchWinningHunterAds,
  WinningHunterError,
} = (await import(winningHunterModuleUrl)) as typeof import("../src/lib/shopify-digital/winning-hunter");

test("builds a server-side API request without putting the key in the URL", () => {
  const url = new URL(buildWinningHunterUrl({ keyword: "digital", country: "US", limit: 50 }));
  assert.equal(url.pathname, "/api/v1/adlibrary");
  assert.equal(url.searchParams.get("keyword"), "digital");
  assert.equal(url.searchParams.get("website"), "SH");
  assert.equal(url.searchParams.get("activestatus"), "true");
  assert.equal(url.searchParams.has("api_key"), false);
});

test("normalizes WinningHunter aliases", () => {
  const ad = normalizeWinningHunterAd({ id: 7, page_name: "ABC Kids", product_name: "Phonics Pack", started: "2026-01-01", status: "active", duplicate_count: "6", reach: "25,000", ad_rank: 2, landing_url: "https://example.com/products/phonics?utm=x" });
  assert.equal(ad.id, "7");
  assert.equal(ad.active, true);
  assert.equal(ad.duplicateCount, 6);
  assert.equal(ad.reach, 25000);
  assert.equal(ad.productName, "Phonics Pack");
});

test("calls WinningHunter with header auth and handles upgrade responses", async () => {
  let header = "";
  const fakeFetch: typeof fetch = async (_url, init) => {
    header = String((init?.headers as Record<string, string>)["X-API-Key"]);
    return new Response(JSON.stringify({ data: [{ id: "a1", page_name: "Store" }], total: 1, scroll: "next" }), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const result = await searchWinningHunterAds({ keyword: "digital" }, { apiKey: "test-key", fetch: fakeFetch });
  assert.equal(header, "test-key");
  assert.equal(result.ads.length, 1);
  assert.equal(result.nextCursor, "next");
  await assert.rejects(() => searchWinningHunterAds({}, { apiKey: "x", fetch: async () => new Response(JSON.stringify({ upgrade: "standard_reach" }), { status: 200 }) }), (error: unknown) => error instanceof WinningHunterError && error.code === "upgrade_required");
});

test("scores real evidence and groups ads by product URL", () => {
  const base = normalizeWinningHunterAd({ id: "1", page_name: "ABC Kids", product_name: "Phonics Pack", started: "2026-01-01", active: true, duplicates: 10, reach: 100000, ad_rank: 1, total_active_ads_on_page: 20, product_price: 9, landing_page_url: "https://example.com/products/phonics?utm=a" });
  const weak = normalizeWinningHunterAd({ id: "2", page_name: "Unknown" });
  assert.ok(scoreWinningHunterAd(base, new Date("2026-07-15")).score > scoreWinningHunterAd(weak, new Date("2026-07-15")).score);
  const duplicate = { ...base, id: "3", landingPageUrl: "https://example.com/products/phonics?utm=b" };
  const ranked = rankProductOpportunities([weak, base, duplicate], new Date("2026-07-15"));
  assert.equal(ranked[0].observedAds, 2);
  assert.match(ranked[0].warnings[0], /not verify sales or profit/i);
});

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const API_URL = "https://api.etilbudsavis.dk/v2/offers/search";
const API_LOCALE = "da_DK";
const API_VERSION = "0.3.0";
const MAX_ITEMS = 30;
const UNIT_TO_LITER: Record<string, number> = { cl: 0.01, ml: 0.001, l: 1, dl: 0.1 };
const UNIT_TO_KG: Record<string, number> = { g: 0.001, kg: 1, hg: 0.1 };

type SearchItem = { id: string; name: string };

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function dateOnly(value: unknown): value is string {
  return typeof value === "string"
    && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function isActiveThisWeek(offer: Record<string, any>, weekStart: string, weekEnd: string) {
  const from = Date.parse(offer.run_from || "");
  const till = Date.parse(offer.run_till || "");
  if (!Number.isFinite(from) || !Number.isFinite(till)) return false;
  const start = Date.parse(`${weekStart}T00:00:00Z`);
  const end = Date.parse(`${weekEnd}T23:59:59.999Z`);
  return from <= end && till >= start;
}

function unitPrice(offer: Record<string, any>, type: "liter" | "kg") {
  const quantity = offer.quantity;
  const size = Number(quantity?.size?.from);
  const pieces = Number(quantity?.pieces?.from ?? 1);
  const unit = String(quantity?.unit?.symbol || "").toLowerCase();
  const factor = (type === "liter" ? UNIT_TO_LITER : UNIT_TO_KG)[unit];
  const price = Number(offer.pricing?.price);
  if (!factor || !Number.isFinite(size) || size <= 0 || !Number.isFinite(pieces) || pieces <= 0 || !Number.isFinite(price)) {
    return null;
  }
  const total = size * pieces * factor;
  return total > 0 ? Math.round((price / total) * 100) / 100 : null;
}

function normalizeOffer(offer: Record<string, any>) {
  const price = Number(offer.pricing?.price);
  if (!Number.isFinite(price) || price < 0) return null;
  const store = String(offer.branding?.name || "").trim();
  if (!store) return null;
  const pricePerLiter = unitPrice(offer, "liter");
  const pricePerKg = unitPrice(offer, "kg");
  return {
    store,
    heading: String(offer.heading || "").trim(),
    description: String(offer.description || "").trim(),
    price: Math.round(price * 100) / 100,
    currency: String(offer.pricing?.currency || "DKK"),
    run_from: String(offer.run_from || ""),
    run_till: String(offer.run_till || ""),
    price_per_liter: pricePerLiter,
    price_per_kg: pricePerKg,
    catalog_page: offer.catalog_page ?? null,
  };
}

async function searchItem(item: SearchItem, latitude: number, longitude: number, radius: number, weekStart: string, weekEnd: string) {
  const params = new URLSearchParams({
    r_lat: String(latitude),
    r_lng: String(longitude),
    r_radius: String(radius),
    r_locale: API_LOCALE,
    api_av: API_VERSION,
    query: item.name,
    offset: "0",
    limit: "100",
  });
  try {
    const response = await fetch(`${API_URL}?${params}`, {
      signal: AbortSignal.timeout(15000),
      headers: { Accept: "application/json" },
    });
    if (!response.ok) {
      return { id: item.id, name: item.name, offers: [], error: `Tilbudstjenesten svarede ${response.status}.` };
    }
    const raw: unknown = await response.json();
    if (!Array.isArray(raw)) {
      return { id: item.id, name: item.name, offers: [], error: "Tilbudstjenesten returnerede et ukendt svarformat." };
    }
    const offers = raw
      .filter((offer): offer is Record<string, any> => Boolean(offer) && typeof offer === "object")
      .filter(offer => isActiveThisWeek(offer, weekStart, weekEnd))
      .map(normalizeOffer)
      .filter(offer => offer !== null);
    return { id: item.id, name: item.name, offers, error: null };
  } catch (error) {
    return {
      id: item.id,
      name: item.name,
      offers: [],
      error: error instanceof Error ? error.message : "Kunne ikke hente tilbud.",
    };
  }
}

Deno.serve(async request => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  if (!supabaseUrl || !anonKey) return json({ error: "Supabase-funktionen mangler serverkonfiguration." }, 500);
  const authorization = request.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Log ind for at søge efter tilbud." }, 401);

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ error: "Din login er ugyldig eller udløbet." }, 401);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Ugyldig anmodning." }, 400);
  }

  const latitude = Number(body.latitude);
  const longitude = Number(body.longitude);
  const radius = Number(body.radius);
  const items = body.items;
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return json({ error: "Ugyldig placering." }, 400);
  }
  if (![5000, 10000, 25000, 50000, 100000].includes(radius)) {
    return json({ error: "Vælg en gyldig søgeradius." }, 400);
  }
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_ITEMS) {
    return json({ error: `Søg efter mellem 1 og ${MAX_ITEMS} varer ad gangen.` }, 400);
  }
  if (!dateOnly(body.week_start) || !dateOnly(body.week_end) || body.week_end < body.week_start) {
    return json({ error: "Ugens datoer er ugyldige." }, 400);
  }
  const searches: SearchItem[] = [];
  for (const item of items) {
    if (!item || typeof item.id !== "string" || typeof item.name !== "string"
        || !item.name.trim() || item.name.trim().length > 120) {
      return json({ error: "En eller flere søgevarer er ugyldige." }, 400);
    }
    searches.push({ id: item.id, name: item.name.trim() });
  }

  const results: Array<Awaited<ReturnType<typeof searchItem>>> = [];
  let next = 0;
  const worker = async () => {
    while (next < searches.length) {
      const index = next++;
      results[index] = await searchItem(
        searches[index], latitude, longitude, radius, body.week_start as string, body.week_end as string
      );
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, searches.length) }, worker));

  return json({
    week_start: body.week_start,
    week_end: body.week_end,
    searches: results,
  });
});

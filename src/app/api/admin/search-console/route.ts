import { createSign } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

/**
 * Onglet SEO : la même « photo » que l'export ZIP de Search Console, mais
 * lue en direct dans l'API Search Console — fini le graphique figé à la date
 * du dernier export déposé à la main.
 *
 * Authentification par compte de service (JWT signé ici, sans dépendance) :
 * `GSC_SERVICE_ACCOUNT` s'il existe, sinon `FIREBASE_SERVICE_ACCOUNT`. Ce
 * compte doit être ajouté comme utilisateur (lecture suffit) de la propriété
 * Search Console, et l'API « Google Search Console API » activée dans son
 * projet Google Cloud. La route renvoie l'adresse du compte quand l'accès est
 * refusé, pour que l'admin dise exactement quoi faire.
 */

const API = "https://www.googleapis.com/webmasters/v3/sites";
const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
/** Propriétés essayées dans l'ordre : domaine, puis préfixe d'URL. */
const SITES = (process.env.GSC_SITE_URL || "sc-domain:robi-app.com,https://robi-app.com/,https://www.robi-app.com/")
  .split(",").map((s) => s.trim()).filter(Boolean);

// Mêmes plafonds que l'import ZIP (src/lib/searchConsole.ts).
const MAX_QUERIES = 500;
const MAX_PAGES = 300;
const MAX_COUNTRIES = 40;
/** Fenêtre glissante : la même que l'export « 3 derniers mois » de Search Console. */
const DAYS = 91;

type SA = { client_email: string; private_key: string; project_id?: string };

function serviceAccount(): SA | null {
  const raw = process.env.GSC_SERVICE_ACCOUNT || process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw) as SA;
    sa.private_key = sa.private_key.replace(/\\n/g, "\n");
    return sa.client_email && sa.private_key ? sa : null;
  } catch {
    return null;
  }
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

async function accessToken(sa: SA): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({
    iss: sa.client_email, scope: SCOPE, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  }));
  const sig = createSign("RSA-SHA256").update(`${head}.${claim}`).sign(sa.private_key).toString("base64url");
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${sig}` }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; error_description?: string };
  if (!json.access_token) throw new Error(`Jeton Google refusé : ${json.error_description || res.status}`);
  return json.access_token;
}

type ApiRow = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };
class GscError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function query(token: string, site: string, body: Record<string, unknown>): Promise<ApiRow[]> {
  const res = await fetch(`${API}/${encodeURIComponent(site)}/searchAnalytics/query`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as { rows?: ApiRow[]; error?: { message?: string } };
  if (!res.ok) throw new GscError(json.error?.message || `search_console_${res.status}`, res.status);
  return json.rows || [];
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const row = (r: ApiRow) => ({
  key: r.keys?.[0] || "",
  clicks: r.clicks,
  impressions: r.impressions,
  ctr: Math.round(r.ctr * 10000) / 100,
  position: Math.round(r.position * 100) / 100,
});
// Les CSV de Search Console écrivent les pays en toutes lettres ; l'API rend
// un code ISO à 3 lettres. On garde le nom français pour rester comparable.
const COUNTRY = new Intl.DisplayNames(["fr"], { type: "region" });
const ISO3: Record<string, string> = {
  fra: "FR", mar: "MA", bel: "BE", che: "CH", can: "CA", usa: "US", gbr: "GB", esp: "ES", deu: "DE", ita: "IT",
  prt: "PT", dza: "DZ", tun: "TN", sen: "SN", civ: "CI", lux: "LU", nld: "NL", ind: "IN", bra: "BR", mex: "MX",
  cmr: "CM", reu: "RE", mco: "MC", irl: "IE", aut: "AT", pol: "PL", rou: "RO", tur: "TR", are: "AE", sau: "SA",
};
const countryName = (c: string) => {
  const two = ISO3[c.toLowerCase()];
  try { return two ? COUNTRY.of(two) || c : c.toUpperCase(); } catch { return c.toUpperCase(); }
};
const DEVICE: Record<string, string> = { DESKTOP: "Ordinateur", MOBILE: "Mobile", TABLET: "Tablette" };

export async function GET(req: Request) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });

  const sa = serviceAccount();
  if (!sa) return NextResponse.json({ error: "Compte de service absent (GSC_SERVICE_ACCOUNT ou FIREBASE_SERVICE_ACCOUNT)." }, { status: 500 });

  // Search Console publie avec ~2 jours de retard : on s'arrête avant-hier.
  const end = new Date(Date.now() - 2 * 86400000);
  const start = new Date(end.getTime() - (DAYS - 1) * 86400000);
  const base = { startDate: iso(start), endDate: iso(end), dataState: "final" };

  try {
    const token = await accessToken(sa);

    // Première propriété qui répond : le compte peut n'avoir accès qu'à l'une.
    let site = "";
    let days: ApiRow[] = [];
    let lastErr: GscError | null = null;
    for (const s of SITES) {
      try {
        days = await query(token, s, { ...base, dimensions: ["date"], rowLimit: 1000 });
        site = s;
        break;
      } catch (e) {
        lastErr = e instanceof GscError ? e : new GscError((e as Error).message, 500);
        if (lastErr.status !== 403 && lastErr.status !== 404) throw lastErr;
      }
    }
    if (!site) {
      return NextResponse.json({
        error: `Search Console refuse l'accès à ${sa.client_email}. Ajoute cette adresse comme utilisateur (droit « Restreint ») de la propriété robi-app.com dans Search Console → Paramètres → Utilisateurs et autorisations.`,
        detail: lastErr?.message,
        serviceAccount: sa.client_email,
      }, { status: 403 });
    }

    const [queries, pages, countries, devices] = await Promise.all([
      query(token, site, { ...base, dimensions: ["query"], rowLimit: MAX_QUERIES }),
      query(token, site, { ...base, dimensions: ["page"], rowLimit: MAX_PAGES }),
      query(token, site, { ...base, dimensions: ["country"], rowLimit: MAX_COUNTRIES }),
      query(token, site, { ...base, dimensions: ["device"], rowLimit: 10 }),
    ]);

    // Graphique par semaine (lundi → dimanche), comme l'export que Ralph déposait.
    const weeks = new Map<string, { clicks: number; impressions: number; posW: number }>();
    for (const d of days) {
      const date = new Date(`${d.keys![0]}T00:00:00Z`);
      const monday = new Date(date.getTime() - ((date.getUTCDay() + 6) % 7) * 86400000);
      const k = iso(monday);
      const w = weeks.get(k) || { clicks: 0, impressions: 0, posW: 0 };
      w.clicks += d.clicks;
      w.impressions += d.impressions;
      w.posW += d.position * d.impressions;
      weeks.set(k, w);
    }
    const daily = [...weeks.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, w]) => ({
        date, clicks: w.clicks, impressions: w.impressions,
        position: w.impressions ? Math.round((w.posW / w.impressions) * 100) / 100 : 0,
      }));

    const clicks = days.reduce((s, d) => s + d.clicks, 0);
    const impressions = days.reduce((s, d) => s + d.impressions, 0);
    const posW = days.reduce((s, d) => s + d.position * d.impressions, 0);

    return NextResponse.json({
      periodStart: base.startDate,
      periodEnd: base.endDate,
      granularity: "week",
      rangeLabel: "Synchro auto · 3 derniers mois",
      totals: {
        clicks, impressions,
        ctr: impressions ? (clicks / impressions) * 100 : 0,
        position: impressions ? Math.round((posW / impressions) * 100) / 100 : 0,
      },
      daily,
      queries: queries.map(row),
      pages: pages.map(row),
      countries: countries.map((r) => ({ ...row(r), key: countryName(r.keys?.[0] || "") })),
      devices: devices.map((r) => ({ ...row(r), key: DEVICE[r.keys?.[0] || ""] || r.keys?.[0] || "" })),
    });
  } catch (e) {
    const status = e instanceof GscError ? e.status : 502;
    let msg = (e as Error).message;
    if (/has not been used|is disabled/i.test(msg)) {
      msg = `Active « Google Search Console API » dans le projet Google Cloud ${sa.project_id || "du compte de service"}, puis réessaie.`;
    }
    return NextResponse.json({ error: msg, serviceAccount: sa.client_email }, { status });
  }
}

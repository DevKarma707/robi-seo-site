import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { verifierJeton } from "@/lib/apiToken";

export const dynamic = "force-dynamic";

/**
 * Publication automatique du blog (un article tous les 2 jours).
 *
 * Appelée par la tâche planifiée Claude, avec le jeton d'automatisation
 * (`Authorization: Bearer $SOCIAL_AUTOMATION_TOKEN`) — jamais la clé du
 * compte de service.
 *
 *   GET  → articles déjà publiés (slug, titre, mots-clés) + mots-clés SEO
 *          « à travailler » sans contenu, pour choisir le sujet suivant.
 *   POST → crée UN article (même schéma que l'import JSON de l'onglet Blog,
 *          cf. `importArticlesFromJson`). Publié directement (choix de Ralph,
 *          déc. 2026) ; un slug déjà pris est refusé (409). Si `keyword`
 *          correspond à un mot-clé suivi, il passe en « contenu-publie ».
 */

const str = (v: unknown, fallback = "") => (typeof v === "string" ? v : fallback);
const strArr = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : undefined;
const faqArr = (v: unknown) =>
  Array.isArray(v)
    ? v
        .filter((x): x is { q: string; a: string } =>
          !!x && typeof (x as { q?: unknown }).q === "string" && typeof (x as { a?: unknown }).a === "string")
        .map((x) => ({ q: x.q, a: x.a }))
    : undefined;
const readMinutes = (t: string) => Math.max(1, Math.round(t.trim().split(/\s+/).length / 200));
const keyOf = (k: string) => k.trim().toLowerCase().replace(/\s+/g, " ");

export async function GET(req: Request) {
  const refus = verifierJeton(req);
  if (refus) return refus;
  const db = adminDb();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  const [arts, kws] = await Promise.all([db.collection("articles").get(), db.collection("seoKeywords").get()]);
  const articles = arts.docs
    .map((d) => d.data())
    .map((a) => ({ slug: a.slug, titleFr: a.titleFr, date: a.date, keywords: a.keywords ?? [], published: a.published }))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const keywords = kws.docs
    .map((d) => d.data())
    .filter((k) => k.status === "a-travailler")
    .map((k) => ({ keyword: k.keyword, segment: k.segment, market: k.market, targetUrl: k.targetUrl, impressions: k.impressions ?? 0, position: k.position ?? null }))
    .sort((a, b) => b.impressions - a.impressions);
  return NextResponse.json({ articles, keywords });
}

export async function POST(req: Request) {
  const refus = verifierJeton(req);
  if (refus) return refus;
  const db = adminDb();
  if (!db) return NextResponse.json({ error: "not_configured" }, { status: 503 });

  let a: Record<string, unknown>;
  try {
    a = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "json_invalide" }, { status: 400 });
  }
  for (const champ of ["slug", "titleFr", "contentFr", "excerptFr"]) {
    if (typeof a[champ] !== "string" || !(a[champ] as string).trim())
      return NextResponse.json({ error: "champ_requis", champ }, { status: 400 });
  }
  const slug = (a.slug as string).trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
    return NextResponse.json({ error: "slug_invalide" }, { status: 400 });

  const col = db.collection("articles");
  if (!(await col.where("slug", "==", slug).limit(1).get()).empty)
    return NextResponse.json({ error: "slug_existant", slug }, { status: 409 });

  const contentFr = a.contentFr as string;
  const contentEn = str(a.contentEn, contentFr);
  const contentEs = str(a.contentEs, contentFr);
  const titleFr = a.titleFr as string;
  const excerptFr = a.excerptFr as string;
  const article: Record<string, unknown> = {
    slug,
    titleFr, titleEn: str(a.titleEn, titleFr), titleEs: str(a.titleEs, titleFr),
    excerptFr, excerptEn: str(a.excerptEn, excerptFr), excerptEs: str(a.excerptEs, excerptFr),
    contentFr, contentEn, contentEs,
    category: str(a.category, "guides"),
    keywords: strArr(a.keywords) ?? [],
    published: true,
    featured: false,
    date: new Date().toISOString().slice(0, 10),
    readTimeFr: readMinutes(contentFr), readTimeEn: readMinutes(contentEn), readTimeEs: readMinutes(contentEs),
    source: "auto",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  for (const k of ["metaDescFr", "metaDescEn", "metaDescEs", "coverImage"]) if (typeof a[k] === "string") article[k] = a[k];
  const tldrFr = strArr(a.tldrFr);
  if (tldrFr) Object.assign(article, { tldrFr, tldrEn: strArr(a.tldrEn) ?? tldrFr, tldrEs: strArr(a.tldrEs) ?? tldrFr });
  const faqFr = faqArr(a.faqFr);
  if (faqFr) Object.assign(article, { faqFr, faqEn: faqArr(a.faqEn) ?? faqFr, faqEs: faqArr(a.faqEs) ?? faqFr });

  const ref = await col.add(article);

  // Le mot-clé visé passe en « contenu publié » dans l'onglet SEO.
  let motCle: string | null = null;
  if (typeof a.keyword === "string" && a.keyword.trim()) {
    const cible = keyOf(a.keyword);
    const kws = await db.collection("seoKeywords").get();
    const hit = kws.docs.find((d) => keyOf(String(d.data().keyword ?? "")) === cible);
    if (hit) {
      motCle = hit.data().keyword;
      await hit.ref.update({
        status: hit.data().status === "a-travailler" ? "contenu-publie" : hit.data().status,
        targetUrl: hit.data().targetUrl || `/fr/blog/${slug}`,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
  }

  return NextResponse.json({ ok: true, id: ref.id, url: `https://robi-app.com/fr/blog/${slug}`, motCle });
}

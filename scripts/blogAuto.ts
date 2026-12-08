/**
 * Publication automatique du blog — l'agent Claude planifié tous les 2 jours.
 *
 *   npx tsx scripts/blogAuto.ts list            articles existants + mots-clés SEO « à travailler » (JSON)
 *   npx tsx scripts/blogAuto.ts publish a.json  publie UN article (schéma de l'import JSON de l'onglet Blog,
 *                                               cf. skill robi-blog / `importArticlesFromJson`)
 *
 * Publication directe (choix de Ralph, déc. 2026) : `published: true`, `source: "auto"`.
 * Un slug déjà pris est refusé. Si le JSON porte `keyword` et qu'il correspond à
 * un mot-clé suivi dans l'onglet SEO, celui-ci passe en « contenu-publie ».
 *
 * Auth : FIREBASE_SERVICE_ACCOUNT (env ou .env.local), comme scripts/kanban.ts.
 */
import fs from "node:fs";
import path from "node:path";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { FieldValue, getFirestore } from "firebase-admin/firestore";

const envFile = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m || process.env[m[1]]) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    process.env[m[1]] = v;
  }
}
const RAW = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!RAW) {
  console.error("FIREBASE_SERVICE_ACCOUNT manquant (env ou .env.local).");
  process.exit(1);
}
const sa = JSON.parse(RAW) as { private_key?: string };
if (sa.private_key) sa.private_key = sa.private_key.replace(/\\n/g, "\n");
const db = getFirestore(getApps()[0] ?? initializeApp({ credential: cert(sa as never) }));

const fail = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};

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

async function list() {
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
  console.log(JSON.stringify({ articles, keywords }, null, 2));
}

async function publish(file: string) {
  const a = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
  for (const champ of ["slug", "titleFr", "contentFr", "excerptFr"]) {
    if (typeof a[champ] !== "string" || !(a[champ] as string).trim()) fail(`champ requis : ${champ}`);
  }
  const slug = (a.slug as string).trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))
    fail(`slug invalide : ${slug}`);

  const col = db.collection("articles");
  if (!(await col.where("slug", "==", slug).limit(1).get()).empty)
    fail(`slug déjà pris : ${slug}`);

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

  console.log(JSON.stringify({ ok: true, id: ref.id, url: `https://robi-app.com/fr/blog/${slug}`, motCle }));
}

// Pas de top-level await : tsx compile en CommonJS (package.json sans "type": "module").
const main = async () => {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "list") await list();
  else if (cmd === "publish" && arg) await publish(arg);
  else fail("usage : blogAuto.ts list | publish <article.json>");
};

main().then(() => process.exit(0)).catch((e) => { console.error("✖", (e as Error).message); process.exit(1); });

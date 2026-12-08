/**
 * Les mains de l'agent Robi (VPS) : il passe par les mêmes fonctions et les mêmes routes
 * que l'admin, connecté comme Ralph (jeton frappé avec le compte de service, comme
 * scripts/socialScheduleViaAdmin.ts). Aucune autre clé n'a besoin d'être copiée.
 *
 * Lecture (libre) :
 *   npx tsx scripts/agent.ts resultats [jours]       Google (Search Console), pubs Meta, app, produit, santé
 *   npx tsx scripts/agent.ts prospects [statut]       fiches de l'onglet Acquisition (todo, contacted, followup…)
 *   npx tsx scripts/agent.ts posts [statut]           posts de l'onglet Réseaux (draft, ready, published…)
 *   npx tsx scripts/agent.ts attente                  ce qui attend le oui de Ralph
 * Écriture interne (libre, ne part chez personne) :
 *   npx tsx scripts/agent.ts prospects-importer <fichier.json>   même schéma que le bouton « Importer JSON » (skill robi-acquisition)
 * Ce qui part chez quelqu'un : préparé ici, envoyé seulement sur le bouton ✅ de Ralph dans Telegram.
 *   npx tsx scripts/agent.ts mail-preparer <idProspect> <fichier.json>   {"objet": "…", "texte": "…"}
 *   npx tsx scripts/agent.ts post-programmer <idPost> <HH:MM>            programme le post à sa date (Blotato)
 *   npx tsx scripts/agent.ts executer <idAttente>                        réservé au bot (ROBI_EXECUTANT=bot)
 *
 * Variables : FIREBASE_SERVICE_ACCOUNT, NEXT_PUBLIC_FIREBASE_* (.env.local ou environnement),
 * ROBI_ATTENTE (dossier des actions en attente, défaut .agent-attente).
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
// Import statique : le même exemplaire de Firestore que src/lib/firebase (un import() dynamique en chargeait un second).
import * as firestore from "firebase/firestore";

const envFile = path.join(process.cwd(), ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, "$2");
  }
}

type Attente =
  | { id: string; type: "mail"; cree: string; resume: string; prospectId: string; objet: string; texte: string }
  | { id: string; type: "post"; cree: string; resume: string; postId: string; heure: string };

const ATTENTE = path.resolve(process.env.ROBI_ATTENTE || ".agent-attente");
const ADMIN_EMAIL = process.env.ROBI_ADMIN_EMAIL || "ralphkaram75014@gmail.com";

/** Connecte le client Firebase de l'admin comme Ralph, puis charge les modules de l'admin. */
const connecter = async () => {
  const { cert, getApps, initializeApp } = await import("firebase-admin/app");
  const { getAuth: getAdminAuth } = await import("firebase-admin/auth");
  const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT || "null");
  if (!sa) throw new Error("FIREBASE_SERVICE_ACCOUNT manquant");
  if (sa.private_key) sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  const admin = getApps()[0] ?? initializeApp({ credential: cert(sa) }, "agent");
  const uid = (await getAdminAuth(admin).getUserByEmail(ADMIN_EMAIL)).uid;
  const jeton = await getAdminAuth(admin).createCustomToken(uid);
  const { auth } = await import("../src/lib/firebase");
  const { signInWithCustomToken } = await import("firebase/auth");
  if (!auth) throw new Error("NEXT_PUBLIC_FIREBASE_* manquant");
  await signInWithCustomToken(auth, jeton);
  return {
    api: await import("../src/lib/adminApi"),
    prospects: await import("../src/lib/prospects"),
    db: (await import("../src/lib/firebase")).db,
    fs: firestore,
  };
};

const sortir = (v: unknown) => console.log(typeof v === "string" ? v : JSON.stringify(v, null, 1));
const essai = async <T>(f: () => Promise<T>) => { try { return await f(); } catch (e) { return { erreur: (e as Error).message }; } };

const lireAttente = (): Attente[] =>
  fs.existsSync(ATTENTE)
    ? fs.readdirSync(ATTENTE).filter((f) => f.endsWith(".json")).map((f) => JSON.parse(fs.readFileSync(path.join(ATTENTE, f), "utf8")))
    : [];
type Nouvelle<T> = T extends unknown ? Omit<T, "id" | "cree"> : never;
const poserAttente = (a: Nouvelle<Attente>) => {
  fs.mkdirSync(ATTENTE, { recursive: true });
  const id = randomUUID().slice(0, 8);
  fs.writeFileSync(path.join(ATTENTE, `${id}.json`), JSON.stringify({ id, cree: new Date().toISOString(), ...a }, null, 1));
  sortir(`En attente du oui de Ralph (${id}) : ${a.resume}. Le bot lui montre le bouton Envoyer ; rien n'est parti.`);
};

const main = async () => {
  const [cmd, a1, a2] = process.argv.slice(2);
  switch (cmd) {
    case "attente":
      return sortir(lireAttente());

    case "resultats": {
      const { api } = await connecter();
      const jours = Number(a1) || 7;
      return sortir({
        google: await essai(async () => {
          const r = (await api.getSearchConsoleLive()) as Record<string, unknown>;
          // La photo complète est lourde : on garde les totaux et le haut des tableaux.
          return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 15) : v]));
        }),
        pubsMeta: await essai(() => api.getMetaAds(jours <= 7 ? "7" : "30")),
        app: await essai(() => api.fetchAppStats()),
        produit: await essai(() => api.fetchProduitReport(jours)),
        sante: await essai(async () => {
          const h = (await api.fetchHealthReport(jours)) as unknown as Record<string, { total?: number; top?: { signature: string; count: number }[] }>;
          return Object.fromEntries(Object.entries(h).filter(([, v]) => v && typeof v === "object" && "total" in v)
            .map(([k, v]) => [k, { total: v.total, top: (v.top || []).slice(0, 3).map((s) => `${s.count}× ${s.signature.slice(0, 120)}`) }]));
        }),
      });
    }

    case "prospects": {
      const { db, fs: f } = await connecter();
      const snap = await f.getDocs(f.collection(db, "prospects"));
      const rows = snap.docs.map((d): Record<string, unknown> => ({ id: d.id, ...d.data() }))
        .filter((p) => !a1 || p.status === a1)
        .map(({ id, company, contactName, email, website, city, segment, status, seqStep, nextActionDate, nextActionLabel, chosenDraft, drafts, touches }) =>
          ({ id, company, contactName, email, website, city, segment, status, seqStep, nextActionDate, nextActionLabel, chosenDraft,
            brouillons: drafts, derniersContacts: Array.isArray(touches) ? touches.slice(-2) : undefined }));
      return sortir(rows);
    }

    case "prospects-importer": {
      if (!a1) throw new Error("prospects-importer <fichier.json>");
      const { prospects } = await connecter();
      return sortir(await prospects.importProspectsFromJson(fs.readFileSync(path.resolve(a1), "utf8")));
    }

    case "posts": {
      const { db, fs: f } = await connecter();
      const snap = await f.getDocs(f.collection(db, "socialPosts"));
      return sortir(snap.docs.map((d): Record<string, unknown> => ({ id: d.id, ...d.data() }))
        .filter((p) => !a1 || p.status === a1)
        .map(({ id, date, channel, market, type, status, caption, visual, image, imageUrl }) =>
          ({ id, date, channel, market, type, status, caption: String(caption || "").slice(0, 300), visuel: !!(visual || image || imageUrl) })));
    }

    case "mail-preparer": {
      if (!a1 || !a2) throw new Error("mail-preparer <idProspect> <fichier.json>");
      const { objet, texte } = JSON.parse(fs.readFileSync(path.resolve(a2), "utf8"));
      if (!objet || !texte) throw new Error("Le fichier doit contenir objet et texte.");
      const { db, fs: f } = await connecter();
      const p = (await f.getDoc(f.doc(db, "prospects", a1))).data();
      if (!p?.email) throw new Error("Prospect introuvable ou sans email.");
      return poserAttente({ type: "mail", prospectId: a1, objet, texte, resume: `mail à ${p.company} (${p.email}) : « ${objet} »` });
    }

    case "post-programmer": {
      if (!a1 || !/^\d{2}:\d{2}$/.test(a2 || "")) throw new Error("post-programmer <idPost> <HH:MM>");
      const { db, fs: f } = await connecter();
      const p = (await f.getDoc(f.doc(db, "socialPosts", a1))).data();
      if (!p) throw new Error("Post introuvable.");
      if (p.status === "published") throw new Error("Post déjà publié.");
      return poserAttente({ type: "post", postId: a1, heure: a2,
        resume: `post ${p.channel} du ${p.date} à ${a2} : « ${String(p.caption || "").slice(0, 140)} »` });
    }

    case "executer": {
      if (process.env.ROBI_EXECUTANT !== "bot") throw new Error("Réservé au bot, sur le bouton de Ralph.");
      const fichier = path.join(ATTENTE, `${a1}.json`);
      if (!/^[0-9a-f]{8}$/.test(a1 || "") || !fs.existsSync(fichier)) throw new Error("Action introuvable (déjà faite ou annulée ?).");
      const act = JSON.parse(fs.readFileSync(fichier, "utf8")) as Attente;
      fs.rmSync(fichier); // une seule exécution, même si l'envoi échoue ensuite
      const { prospects, db, fs: f } = await connecter();
      if (act.type === "mail") {
        const snap = await f.getDoc(f.doc(db, "prospects", act.prospectId));
        if (!snap.exists()) throw new Error("Prospect introuvable.");
        await prospects.envoyerMailProspect({ id: snap.id, ...(snap.data() as Record<string, unknown>) } as never,
          { subject: act.objet, body: act.texte }, "Envoyé par l'agent Robi (oui de Ralph sur Telegram)");
        return sortir(`Mail parti : ${act.resume}`);
      }
      const { getAuth } = await import("firebase/auth");
      const token = await getAuth().currentUser!.getIdToken();
      const r = await fetch(`${process.env.ROBI_SITE_URL || "https://robi-app.com"}/api/social/schedule`, {
        method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: act.postId, heure: act.heure }),
      });
      const corps = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) throw new Error(`Programmation refusée (${r.status}) : ${corps.error || "?"}`);
      return sortir(`Post programmé : ${act.resume}`);
    }

    default:
      throw new Error("Commande inconnue. Voir l'en-tête de scripts/agent.ts.");
  }
};

// Firebase garde des connexions ouvertes : on sort à la main, mais seulement une fois la sortie écrite
// (un process.exit direct coupe une longue réponse envoyée dans un tube).
const finir = (code: number) => process.stdout.write("", () => process.exit(code));
main().then(() => finir(0)).catch((e) => { console.error("✖", (e as Error).message); finir(1); });

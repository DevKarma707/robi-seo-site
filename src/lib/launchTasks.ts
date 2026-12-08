// Kanban du lancement Robi.
//
// Le backlog initial n'est pas générique : c'est la liste réelle de ce qui reste
// à faire, constituée pendant les audits (webhook Polar, santé de l'app, SEO,
// stores, conformité). Chaque tâche porte son propriétaire, pour que Ralph voie
// d'un coup d'œil ce qu'il peut déléguer.
import {
  collection, addDoc, updateDoc, deleteDoc, doc, query, orderBy, onSnapshot,
  serverTimestamp, getDocs, writeBatch, deleteField, Timestamp,
} from "firebase/firestore";
import { db } from "./firebase";

export type TaskColumn = "todo" | "doing" | "review" | "blocked" | "done";
export type TaskOwner = "ralph" | "claude";
export type TaskEffort = "S" | "M" | "L";
export type TaskCategory =
  | "paiement" | "produit" | "mobile" | "seo" | "acquisition"
  | "influenceurs" | "conformite" | "lancement";

export interface LaunchTask {
  id?: string;
  title: string;
  detail?: string;
  column: TaskColumn;
  category: TaskCategory;
  owner: TaskOwner;
  effort: TaskEffort;
  priority: 1 | 2 | 3;      // 1 = à faire en premier
  /** Rang dans la colonne. Les décimales évitent de réécrire toute la colonne. */
  order: number;
  blockedBy?: string;
  doneAt?: string;
  /**
   * Claude peut la mener seul, sans action de Ralph (pas de compte à créer,
   * pas de paiement, pas de clic dans un dashboard tiers).
   * Champ optionnel exprès — voir isAutomatable().
   */
  automatable?: boolean;
  /** Dernier passage de l'agent sur la carte (`kanban.ts agent …`). */
  agent?: AgentTrace;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AgentStatus = "en-cours" | "pr" | "bloque";

export interface AgentTrace {
  status: AgentStatus;
  note?: string;
  prUrl?: string;
  at: string; // ISO
}

export const AGENT_STATUS_LABEL: Record<AgentStatus, string> = {
  "en-cours": "en cours",
  pr: "PR ouverte",
  bloque: "bloqué",
};

/**
 * Le champ `automatable` n'existe pas sur les tâches créées avant son
 * introduction, et le tableau était déjà semé. Plutôt qu'une migration, on
 * retombe sur le propriétaire : le backlog a été réparti exactement sur ce
 * critère — `claude` porte ce qui se fait sans Ralph, `ralph` ce qui exige
 * un compte, un paiement ou un accès externe. Un marquage explicite, lui,
 * l'emporte toujours.
 */
export const isAutomatable = (t: LaunchTask): boolean =>
  t.automatable ?? t.owner === "claude";

export const COLUMN_META: Record<TaskColumn, { label: string; color: string }> = {
  todo:    { label: "À faire",  color: "#94a3b8" },
  doing:   { label: "En cours", color: "#fbbf24" },
  review:  { label: "À valider", color: "#a78bfa" },
  blocked: { label: "Bloqué",   color: "#f87171" },
  done:    { label: "Fait",     color: "#BEF221" },
};

export const COLUMNS: TaskColumn[] = ["todo", "doing", "review", "blocked", "done"];

export const CATEGORY_META: Record<TaskCategory, { label: string; color: string }> = {
  paiement:    { label: "Paiement",    color: "#BEF221" },
  produit:     { label: "Produit",     color: "#60a5fa" },
  mobile:      { label: "Mobile",      color: "#a78bfa" },
  seo:         { label: "SEO",         color: "#34d399" },
  acquisition: { label: "Acquisition", color: "#fb923c" },
  influenceurs:{ label: "Influenceurs",color: "#22d3ee" },
  conformite:  { label: "Conformité",  color: "#f472b6" },
  lancement:   { label: "Lancement",   color: "#fbbf24" },
};

export const CATEGORIES = Object.keys(CATEGORY_META) as TaskCategory[];

export const EFFORT_LABEL: Record<TaskEffort, string> = {
  S: "< 30 min", M: "1-3 h", L: "> 1 jour",
};

const col = () => collection(db, "launchTasks");

export const subscribeToTasks = (
  cb: (rows: LaunchTask[]) => void,
  onError?: (e: unknown) => void
) =>
  onSnapshot(
    query(col(), orderBy("order", "asc")),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() } as LaunchTask))),
    (e) => (onError ? onError(e) : console.error("[subscribeToTasks]", e))
  );

export const addTask = (t: Omit<LaunchTask, "id">) =>
  addDoc(col(), { ...t, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

export const updateTask = (id: string, patch: Partial<LaunchTask>) =>
  updateDoc(doc(db, "launchTasks", id), { ...patch, updatedAt: serverTimestamp() });

export const deleteTask = (id: string) => deleteDoc(doc(db, "launchTasks", id));

/** Marque explicitement une tâche comme automatisable, ou non. */
export const setAutomatable = (id: string, value: boolean) =>
  updateTask(id, { automatable: value });

/**
 * Brief autonome à coller dans une session Claude Code.
 *
 * Autonome au sens strict : la session qui le reçoit n'a pas accès à ce
 * tableau ni à cette conversation. Tout ce qui est nécessaire pour agir doit
 * donc tenir dans le texte — d'où le rappel des chemins de repo, l'app et le
 * site étant deux dépôts distincts.
 */
export const buildBrief = (t: LaunchTask): string => {
  // Assemblé en blocs joints par une ligne vide : une tâche sans détail ni
  // dépendance ne laisse ainsi pas de trous dans le texte collé.
  const blocks = [
    `Tâche : ${t.title}`,
    t.detail ? `Contexte :\n${t.detail}` : null,
    t.blockedBy
      ? `⚠️ Dépend de : ${t.blockedBy} — vérifie que c'est fait avant de commencer.`
      : null,
    `Catégorie : ${CATEGORY_META[t.category].label} · Effort estimé : ${EFFORT_LABEL[t.effort]} · Priorité P${t.priority}`,
    [
      "Projet Robi, deux dépôts distincts :",
      "- ~/Desktop/ROBI/ROBI_APP — l'app (Vite + React + Firebase), repo DevKarma707/ROBI_AI",
      "- ~/Desktop/ROBI/ROBI_WEB — le site public et l'admin (Next.js), repo DevKarma707/robi-seo-site",
      "",
      // Le CLAUDE.md du dépôt ouvert est chargé automatiquement : inutile de
      // recopier ici le prix, l'échéance Factur-X ou les pièges connus, ce
      // serait deux sources de vérité qui divergeraient. On y renvoie.
      "Le CLAUDE.md du dépôt ouvert porte le contexte produit et les pièges connus — le lire avant d'agir.",
      "Documents de travail éventuels : ~/Desktop/ROBI_PARTAGE (synchronisé depuis l'onglet Fichiers).",
    ].join("\n"),
    "Localise le code concerné avant de proposer un changement.",
  ];
  return blocks.filter((b): b is string => b !== null).join("\n\n");
};

// ─── Ouverture directe dans Claude Code ───────────────────────────────
//
// L'app Claude (bureau) gère le lien documenté `claude://code/new` : il ouvre
// une session Code dans l'app, composeur pré-rempli avec `q`, sur `folder`
// (chemin absolu, l'app demande de confirmer le dossier). Pas de paramètre
// « nouvelle fenêtre ». `q` est tronqué vers 14 000 caractères.
// Avant (déc. 2026) : `claude-cli://open`, qui ouvrait le Terminal.
//
// Chemins absolus en dur : un deep link ne peut pas les déduire, et cet admin
// n'a qu'un seul utilisateur. À corriger ici si la machine change.
export type RepoKey = "app" | "site";

const REPO_PATH: Record<RepoKey, string> = {
  app: "/Users/ralphkaram/Desktop/ROBI/ROBI_APP",
  site: "/Users/ralphkaram/Desktop/ROBI/ROBI_WEB",
};

/**
 * Dépôt le plus probable selon la catégorie. Heuristique assumée : certaines
 * tâches touchent les deux (Polar a un webhook côté site et un service côté
 * app), d'où le rappel des deux chemins dans le brief lui-même.
 */
export const repoOf = (c: TaskCategory): RepoKey =>
  ({
    paiement: "site",      // le webhook Polar vit dans /api/webhooks/polar
    produit: "app",
    mobile: "app",
    conformite: "app",
    seo: "site",
    acquisition: "site",
    influenceurs: "site",
    lancement: "site",
  } as const)[c];

/** L'app tronque `q` vers 14 000 caractères : marge de sécurité. */
const MAX_QUERY = 12000;

/**
 * Ouvre la tâche dans le panneau Claude de VS Code.
 *
 * L'extension enregistre son handler d'URI à l'exécution
 * (window.registerUriHandler), sans le déclarer dans package.json — d'où
 * l'impression trompeuse qu'il n'existe pas. Il accepte `prompt` et `session`,
 * et déclenche claude-vscode.primaryEditor.open : le panneau, pas un terminal.
 *
 * Aucun paramètre de dossier n'existe : le panneau s'ouvre dans la fenêtre VS
 * Code active. Passer par le runner local règle ce point en ouvrant d'abord le
 * bon dépôt ; ce lien direct est le repli quand le runner ne tourne pas.
 */
export const buildVSCodeLink = (t: LaunchTask): string =>
  `vscode://anthropic.claude-code/open?prompt=${encodeURIComponent(buildBrief(t))}`;

/**
 * Lien qui ouvre une session Claude Code sur la tâche. Ne fonctionne que sur
 * une machine où Claude Code est installé — ailleurs, le navigateur ne sait
 * pas quoi faire du schéma et il ne se passe rien.
 */
export const buildDeepLink = (t: LaunchTask): string => claudeLink(buildBrief(t), repoOf(t.category));

/** Même lien pour n'importe quel brief (ex. un incident de l'onglet Santé). */
export const claudeLink = (brief: string, repo: RepoKey): string => {
  const q = encodeURIComponent(brief.slice(0, MAX_QUERY));
  return `claude://code/new?q=${q}&folder=${encodeURIComponent(REPO_PATH[repo])}`;
};

/**
 * Édition du titre et du détail. Passe par deleteField() quand le détail est
 * vidé : `detail: undefined` ferait lever updateDoc(), le SDK n'étant pas
 * initialisé avec ignoreUndefinedProperties.
 */
export const updateTaskText = (id: string, title: string, detail: string) =>
  updateDoc(doc(db, "launchTasks", id), {
    title,
    detail: detail.trim() ? detail.trim() : deleteField(),
    updatedAt: serverTimestamp(),
  });

/** Déplace une tâche dans une colonne, à la position voulue. */
export const moveTask = (
  task: LaunchTask,
  column: TaskColumn,
  before: LaunchTask | null,
  after: LaunchTask | null
) => {
  const lo = before?.order ?? (after ? after.order - 2 : 0);
  const hi = after?.order ?? lo + 2;
  return updateDoc(doc(db, "launchTasks", task.id!), {
    column,
    order: (lo + hi) / 2,
    updatedAt: serverTimestamp(),
    ...(column === "done" && !task.doneAt ? { doneAt: new Date().toISOString().slice(0, 10) } : {}),
    // deleteField() et non undefined : le SDK est initialisé sans
    // ignoreUndefinedProperties, donc `doneAt: undefined` faisait lever
    // updateDoc(). Sortir une tâche de « Fait » échouait à tous les coups,
    // silencieusement depuis les boutons de déplacement (promesse non
    // attrapée) — une tâche passée en Fait par erreur y restait coincée.
    ...(column !== "done" ? { doneAt: deleteField() } : {}),
  });
};

// ─── Backlog initial ──────────────────────────────────────────────────
type Seed = Omit<LaunchTask, "id" | "column" | "order" | "createdAt" | "updatedAt">;

/**
 * Ce qui reste réellement à faire au 30/07/2026. Issu des audits menés sur le
 * webhook Polar, la santé de l'app, le SEO, les stores et la conformité.
 */
export const SEED_TASKS: Seed[] = [
  // ── Issu de l'audit du 13/09/2026 : sécurité, IA et paiement ──────
  { title: "Déployer les correctifs de sécurité sur les Cloud Functions", category: "produit", owner: "ralph", effort: "S", priority: 1,
    detail: "Trois failles fermées dans le code mais pas encore en production : accès Pro auto-accordé via les règles Firestore, prise de contrôle de compte via un jeton Google d'une autre application, et lecture des documents d'un tiers par sendDocumentEmailV2. Vercel ne déploie pas les functions ni les règles.\n\ncd ~/Desktop/ROBI_V1_READY && git pull\ncd functions && npm run build && cd ..\nfirebase deploy --only functions,firestore:rules,storage" },
  { title: "Débloquer l'accès à Gemini refusé par Google", category: "produit", owner: "ralph", effort: "S", priority: 1,
    detail: "L'IA renvoie « 403 — Your project has been denied access » depuis generativelanguage.googleapis.com. Console Google Cloud → projet robi-ai-system → Facturation, puis vérifier que Generative Language API est activée et que la clé n'a pas de restriction. Si tout est vert, c'est le support Google. Aucune ligne de code ne corrige ça." },
  { title: "Traiter les paiements encaissés sans compte rattaché", category: "paiement", owner: "claude", effort: "S", priority: 1,
    detail: "Le webhook consigne désormais dans _unlinked_payments les paiements dont le compte Robi reste introuvable — quelqu'un qui paie sans compte, ou avec une autre adresse. À relever régulièrement : chaque ligne est un client qui a payé et n'a rien reçu." },
  { title: "Créer le secret FIREBASE_SERVICE_ACCOUNT sur GitHub", category: "produit", owner: "ralph", effort: "S", priority: 2,
    detail: "Le jeton stocké a expiré — prouvé par un 401 sur cloudresourcemanager dans les logs du workflow. Firebase → Paramètres du projet → Comptes de service → Générer une clé, puis GitHub → Settings → Secrets → FIREBASE_SERVICE_ACCOUNT. Le workflow l'attend déjà et les déploiements redeviennent automatiques." },
  { title: "Décider si le quota gratuit s'applique côté serveur", category: "paiement", owner: "ralph", effort: "S", priority: 2,
    detail: "La limite de 2 documents n'est vérifiée que dans le navigateur : une règle Firestore récursive court-circuitait le contrôle serveur. L'activer bloquerait net les comptes gratuits déjà au-dessus du seuil — c'est une décision produit, pas technique." },
  { title: "Poser les liens tracés sur chaque canal de diffusion", category: "acquisition", owner: "ralph", effort: "S", priority: 2,
    detail: "La provenance des inscrits est désormais enregistrée, mais seulement si le lien la porte. Bio Instagram, stories, TikTok : ajouter ?utm_source=instagram&utm_medium=bio. Sans tag le référent est quand même capté, avec tag on distingue la bio des stories." },
  { title: "Tester la connexion Apple native sur un appareil", category: "mobile", owner: "ralph", effort: "M", priority: 2,
    blockedBy: "Créer les comptes développeur Apple et Google Play",
    detail: "Le flux a été réécrit : l'ancien passait par le support OAuth Cordova, arrêté avec Firebase Dynamic Links le 25 août 2025. La logique du nonce est couverte par des tests, mais l'aller-retour avec Apple demande Xcode et un appareil. À vérifier avant toute soumission." },
  { title: "Déclarer un Service ID Apple pour la connexion Android", category: "mobile", owner: "ralph", effort: "S", priority: 3,
    detail: "Sur iOS l'identifiant du bundle suffit. Sur Android, Apple exige un Service ID et une URL de retour déclarés dans le compte développeur, à poser dans VITE_APPLE_SERVICE_ID et VITE_APPLE_REDIRECT_URI. Sans eux la connexion Apple lève une erreur explicite sur Android." },

  // ── Paiement — rien d'autre ne compte tant que l'argent n'entre pas ──
  { title: "Cocher `subscription.active` dans le webhook Polar", category: "paiement", owner: "ralph", effort: "S", priority: 1,
    detail: "Polar → Settings → Webhooks → ROBI SUB → Details. C'est le seul event manquant sur les 8 nécessaires." },
  { title: "Faire un achat réel de bout en bout", category: "paiement", owner: "ralph", effort: "S", priority: 1,
    detail: "Avec un compte test. C'est le seul test qui prouve toute la chaîne : checkout → paiement → webhook → accès Pro activé. Zéro vente n'a jamais transité." },
  { title: "Vérifier que le compte passe bien en Pro après l'achat", category: "paiement", owner: "claude", effort: "S", priority: 1,
    detail: "Contrôle des logs de la fonction et du flag isPro dans users/{uid}/settings/company." },
  { title: "Créer un token Polar avec le scope orders:read", category: "paiement", owner: "ralph", effort: "S", priority: 2,
    detail: "Débloque le chiffre d'affaires réel, le MRR et les remboursements dans l'onglet Pilotage." },
  { title: "Brancher le revenu réel Polar dans le Pilotage", category: "paiement", owner: "claude", effort: "M", priority: 2,
    blockedBy: "Token Polar avec scope orders:read" },

  // ── Produit ──
  { title: "Rendre le champ pays obligatoire à l'inscription", category: "produit", owner: "claude", effort: "M", priority: 1,
    detail: "16 comptes sur 19 n'ont aucun pays renseigné. Or le pays conditionne la TVA et le Factur-X : la conformité repose sur du vide pour 84 % des comptes. Plus petit changement à fort impact de toute la liste." },
  { title: "Ouvrir un compte PostHog et poser la clé dans Vercel", category: "produit", owner: "ralph", effort: "S", priority: 1,
    detail: "PostHog est un outil d'analytics PRODUIT : il enregistre ce que font les gens à l'intérieur de l'app — quelles étapes ils franchissent, où ils abandonnent — plus les erreurs JavaScript et le replay de session. Google Analytics dit qui vient sur le site ; PostHog dit ce qui se passe une fois connecté. C'est lui qui répondra à « pourquoi 16 inscrits sur 19 n'ont jamais créé de document ». Compte sur posthog.com en région EU (RGPD), puis coller VITE_POSTHOG_KEY dans Vercel. Le code de l'app est déjà câblé : il ne manque que la variable." },
  { title: "Persister les métriques IA", category: "produit", owner: "claude", effort: "M", priority: 2,
    detail: "aiPerformanceLogger garde 100 métriques en mémoire et les perd au rechargement. Latence Gemini et taux d'échec de génération : c'est le cœur du produit et on est aveugle dessus." },
  { title: "Instrumenter le funnel produit dans PostHog", category: "produit", owner: "claude", effort: "M", priority: 2,
    detail: "signup, first_document_created, checkout_started, checkout_completed, pdf_downloaded.", blockedBy: "Compte PostHog" },
  { title: "Supprimer le dossier landing-page/ du repo de l'app", category: "produit", owner: "claude", effort: "S", priority: 3,
    detail: "Ancien site mort, repo séparé, liens en href=\"#\". Il ne sert plus à rien et prête à confusion avec robi-seo-site." },

  // ── Mobile — annoncé partout, publié nulle part ──
  { title: "Corriger la fiche annuaires qui annonce iOS et Android", category: "mobile", owner: "claude", effort: "S", priority: 1,
    detail: "La fiche produit du plan backlinks dit « Disponible sur le web, iOS et Android ». Vérifié : com.robi.app renvoie 0 résultat chez Apple et 404 chez Google. Vérifiable en dix secondes par un annuaire." },
  { title: "Créer les comptes développeur Apple et Google Play", category: "mobile", owner: "ralph", effort: "M", priority: 2,
    detail: "99 $/an chez Apple, 25 $ une fois chez Google." },
  { title: "Préparer les captures et fiches store (FR/EN/ES)", category: "mobile", owner: "claude", effort: "M", priority: 2 },
  { title: "Soumettre l'app iOS à la revue", category: "mobile", owner: "ralph", effort: "M", priority: 2,
    blockedBy: "Compte développeur Apple" },
  { title: "Publier l'app Android", category: "mobile", owner: "ralph", effort: "M", priority: 2,
    blockedBy: "Compte Google Play" },
  { title: "Rebrancher les boutons stores sur le site", category: "mobile", owner: "claude", effort: "S", priority: 3,
    blockedBy: "Apps publiées" },

  // ── SEO — la seule source d'acquisition qui fonctionne déjà ──
  { title: "Exporter les requêtes Search Console des 30 derniers jours", category: "seo", owner: "ralph", effort: "S", priority: 1,
    detail: "Deux clients sont arrivés par le SEO sans qu'on sache sur quelle requête. C'est l'inconnue la plus chère du moment." },
  { title: "Analyser l'export et identifier la veine à creuser", category: "seo", owner: "claude", effort: "M", priority: 1,
    blockedBy: "Export Search Console" },
  { title: "Écrire le cluster Factur-X / facture électronique 2026", category: "seo", owner: "claude", effort: "L", priority: 1,
    detail: "Avantage n°1 : obligation au 1er septembre 2026, et Robi est déjà conforme. Cinq mois d'avance sur les concurrents à convertir en trafic." },
  { title: "Page de comparaison Robi vs Facture.net / Henrri / Abby", category: "seo", owner: "claude", effort: "M", priority: 2,
    detail: "Avec JSON-LD SoftwareApplication et le prix." },
  { title: "Exécuter le plan de backlinks", category: "seo", owner: "ralph", effort: "L", priority: 2,
    detail: "Le plan existe déjà dans RALPH X SPACE/Robi/Plan Backlinks SEO Facture AI.md." },
  { title: "Vérifier l'indexation des 22 pages du sitemap", category: "seo", owner: "claude", effort: "S", priority: 3 },

  { title: "Basculer la mention TVA de franchise vers l'art. L. 233-3 du CIBS au 1er janvier 2027", category: "conformite", owner: "claude", effort: "S", priority: 2,
    detail: "Ordonnance n° 2026-671 du 27/07/2026 : la recodification de la TVA dans le CIBS est reportée au 1er janvier 2027. Jusqu'au 31/12/2026, la bonne mention reste « TVA non applicable, art. 293 B du CGI » (ce que l'app écrit aujourd'hui, correct). À partir du 01/01/2027 : « TVA non applicable, art. L. 233-3 du CIBS » (et non L. 223-3) ; l'ancienne référence reste acceptée jusqu'au 30/06/2028. À changer dans ~/Desktop/ROBI_V1_READY : utils/facturx/xmlGenerator.ts (exemptionReason, BT-121), la mention imprimée sur le PDF et locales/fr.json (vat_not_subject_desc) — idéalement selon la date d'émission de la facture." },

  // Issus de l'analyse Search Console du 14/09/2026 (content/seo/gsc-analyse-2026-09.md).
  { title: "Demander l'indexation des 3 pages retravaillées", category: "seo", owner: "ralph", effort: "S", priority: 1,
    detail: "Search Console → Inspection de l'URL → Demander l'indexation : robi-app.com/fr/facture-ai, robi-app.com/en/facture-ai, robi-app.com/fr/industries/sophrologue." },
  { title: "Publier l'article « Logiciel de gestion des factures avec IA »", category: "seo", owner: "ralph", effort: "S", priority: 1,
    detail: "Blog → Importer JSON → content/blog/article-gestion-factures-ia-2026.json, puis passer en ligne. Levier 3 de l'analyse (≈140 impressions sans page qui réponde)." },
  { title: "Obtenir des liens vers /en/facture-ai depuis les annuaires IA anglophones", category: "seo", owner: "ralph", effort: "M", priority: 2,
    detail: "Levier 1 : la page anglaise est en page 2 (« invoice ai » position 16, 240 impressions, 0 clic). There's An AI For That, Futurepedia et G2 sont déjà dans le segment Backlinks de l'onglet Acquisition." },
  { title: "Importer l'export Search Console chaque mois dans Analytics", category: "seo", owner: "ralph", effort: "S", priority: 2,
    detail: "Search Console → Performances → 3 derniers mois → Exporter → ZIP, puis déposer dans le bloc Search Console de l'onglet Analytics. Prochain : mi-octobre." },
  { title: "Mesurer l'effet des leviers de septembre", category: "seo", owner: "claude", effort: "S", priority: 2,
    detail: "Comparer l'export d'octobre à celui du 14/09 dans l'onglet Analytics : positions de « facture ia », « invoice ai », « ai invoice », « logiciel de gestion des factures avec ia », « logiciel facturation sophrologue ». Proposer la suite.",
    blockedBy: "Export Search Console d'octobre" },

  // ── Acquisition ──
  { title: "Créer le sous-domaine d'envoi mail.robi-app.com", category: "acquisition", owner: "ralph", effort: "M", priority: 1,
    detail: "Avec ses propres SPF, DKIM et DMARC, isolé du SMTP transactionnel. Sans ça, du démarchage marqué comme spam ferait cesser l'arrivée des factures de tes clients." },
  { title: "Renseigner les variables SMTP_OUTREACH_* dans Vercel", category: "acquisition", owner: "ralph", effort: "S", priority: 1,
    blockedBy: "Sous-domaine d'envoi" },
  { title: "Constituer une première liste de 30 experts-comptables", category: "acquisition", owner: "claude", effort: "M", priority: 1,
    detail: "Segment à effet de levier maximal : un cabinet recommande l'outil à des dizaines de clients TPE d'un coup." },
  { title: "Constituer une liste de 50 artisans et freelances", category: "acquisition", owner: "claude", effort: "M", priority: 2 },
  { title: "Envoyer les 30 premiers emails de prospection", category: "acquisition", owner: "ralph", effort: "M", priority: 2,
    blockedBy: "SMTP de prospection configuré" },
  { title: "Contacter 5 coworkings pour une session Factur-X", category: "acquisition", owner: "ralph", effort: "M", priority: 3,
    detail: "Contenu utile pour leur communauté, accès groupé pour toi." },

  // ── Influenceurs ──
  { title: "Créer 3 codes promo dans Polar", category: "influenceurs", owner: "ralph", effort: "S", priority: 2,
    detail: "Polar → Products → Discounts. Puis coller les codes dans les fiches de l'onglet Influenceurs." },
  { title: "Repérer 10 créateurs qui parlent aux indépendants", category: "influenceurs", owner: "claude", effort: "M", priority: 2,
    detail: "LinkedIn, YouTube et TikTok « freelance / auto-entrepreneur / gestion ». À importer dans le segment Influenceurs." },
  { title: "Négocier les 3 premiers partenariats", category: "influenceurs", owner: "ralph", effort: "M", priority: 3 },

  { title: "Écran d'accueil qui montre quoi faire en premier", category: "produit", owner: "claude", effort: "M", priority: 2,
    detail: "84 % des inscrits ne créent jamais de document. Avant d'instrumenter la mesure, traiter la cause la plus probable : rien n'indique par où commencer à l'ouverture." },
  { title: "Relancer par email les comptes inscrits sans document", category: "produit", owner: "claude", effort: "M", priority: 2,
    detail: "16 comptes concernés aujourd'hui. Une relance à J+2 avec un exemple concret coûte un email et récupère des activations déjà payées en acquisition." },

  // ── Conformité ──
  { title: "Double-contrôle Factur-X sur le validateur FNFE-MPE", category: "conformite", owner: "ralph", effort: "S", priority: 1,
    detail: "Upload manuel sur services.fnfe-mpe.org. veraPDF et le schematron CEN passent déjà ; c'est le dernier contrôle avant la beta." },
  { title: "Relire les CGV et la politique de confidentialité", category: "conformite", owner: "ralph", effort: "M", priority: 2,
    detail: "Les pages existent et répondent en 200, mais leur contenu n'a jamais été audité." },
  { title: "Vérifier la conformité du bandeau cookies", category: "conformite", owner: "claude", effort: "S", priority: 3,
    detail: "GA4 est chargé sur le site : il faut un consentement préalable pour les cookies analytiques." },

  { title: "Vérifier que les mentions légales nomment la bonne entité", category: "conformite", owner: "ralph", effort: "S", priority: 2,
    detail: "Raison sociale, SIREN, adresse, directeur de publication, hébergeur. C'est le premier point que regarde un client pro avant de payer, et le premier reproche en cas de litige." },
  { title: "Lister les sous-traitants qui touchent des données clients", category: "conformite", owner: "claude", effort: "M", priority: 2,
    detail: "Firebase, Vercel, Polar, Gemini, l'envoi d'emails. Le RGPD impose de les nommer dans la politique de confidentialité et d'avoir leurs conditions de traitement. Aujourd'hui la page existe mais la liste n'a jamais été établie." },
  { title: "Tester une restauration de sauvegarde Firestore", category: "conformite", owner: "ralph", effort: "M", priority: 2,
    detail: "Une sauvegarde qu'on n'a jamais restaurée n'est pas une sauvegarde. À faire une fois, sur un projet de test, avant d'avoir des clients payants à perdre." },

  { title: "Préparer un kit prêt à publier pour les partenaires", category: "influenceurs", owner: "claude", effort: "M", priority: 2,
    detail: "Visuels, accroches, lien avec code promo, ce qu'on peut dire et ne pas dire. Un partenaire qui doit tout écrire lui-même ne publie pas." },
  { title: "Page d'atterrissage dédiée aux codes promo", category: "influenceurs", owner: "claude", effort: "M", priority: 3,
    detail: "Le code arrive déjà appliqué et la page reprend le discours du créateur. Sans ça, le trafic d'un partenariat atterrit sur la home et se dilue." },

  // ── Lancement ──
  { title: "Préparer le lancement Product Hunt", category: "lancement", owner: "claude", effort: "M", priority: 3,
    detail: "Visuels, tagline, premier commentaire, liste de soutiens à prévenir." },
  { title: "Écrire 10 posts réseaux sociaux sur l'échéance de septembre", category: "lancement", owner: "claude", effort: "M", priority: 2,
    detail: "Le sujet Factur-X est pédagogique : il se partage tout seul." },
  { title: "Mettre en place une page de statut publique", category: "lancement", owner: "claude", effort: "M", priority: 3,
    detail: "Les données de l'onglet Santé existent déjà, il suffit de les exposer en lecture." },
];

/**
 * Ajoute les tâches du backlog absentes du tableau, sans toucher aux autres.
 *
 * `seedTasks` refuse de tourner dès qu'une tâche existe, ce qui est correct
 * pour un premier chargement mais rend tout enrichissement du backlog
 * invisible sur un tableau déjà semé. La comparaison se fait sur le titre
 * normalisé : une tâche que Ralph a renommée ou supprimée volontairement
 * n'est pas réintroduite à l'identique, mais une nouvelle l'est.
 */
export const mergeSeedTasks = async (): Promise<{ added: number; already: number }> => {
  const snap = await getDocs(col());
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  const seen = new Set(snap.docs.map((d) => norm((d.data() as LaunchTask).title || "")));

  const missing = SEED_TASKS.filter((t) => !seen.has(norm(t.title)));
  if (missing.length === 0) return { added: 0, already: snap.size };

  const batch = writeBatch(db);
  missing.forEach((t, i) => {
    batch.set(doc(col()), {
      ...t,
      column: (t.blockedBy ? "blocked" : "todo") as TaskColumn,
      order: t.priority * 1000 + 500 + i,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
  return { added: missing.length, already: snap.size };
};

/** Suppression en lot, pour faire le ménage sans cliquer trente fois. */
export const deleteTasks = async (ids: string[]): Promise<void> => {
  if (!ids.length) return;
  // Firestore plafonne un batch à 500 écritures.
  for (let i = 0; i < ids.length; i += 400) {
    const batch = writeBatch(db);
    ids.slice(i, i + 400).forEach((id) => batch.delete(doc(db, "launchTasks", id)));
    await batch.commit();
  }
};

/** Modification en lot (colonne, catégorie, propriétaire, priorité…). */
export const patchTasks = async (ids: string[], patch: Partial<LaunchTask>): Promise<void> => {
  if (!ids.length) return;
  for (let i = 0; i < ids.length; i += 400) {
    const batch = writeBatch(db);
    ids.slice(i, i + 400).forEach((id) =>
      batch.update(doc(db, "launchTasks", id), { ...patch, updatedAt: serverTimestamp() })
    );
    await batch.commit();
  }
};

/** Charge le backlog. Ne fait rien si des tâches existent déjà. */
export const seedTasks = async (): Promise<{ created: number; skipped: boolean }> => {
  const existing = await getDocs(col());
  if (!existing.empty) return { created: 0, skipped: true };

  const batch = writeBatch(db);
  SEED_TASKS.forEach((t, i) => {
    const ref = doc(col());
    batch.set(ref, {
      ...t,
      // Une tâche qui déclare une dépendance est bloquée, par définition :
      // la ranger dans « À faire » mettait 10 tâches non actionnables au
      // milieu de celles qui le sont, et laissait la colonne « Bloqué »
      // vide en permanence.
      column: (t.blockedBy ? "blocked" : "todo") as TaskColumn,
      // Priorité d'abord, ordre de déclaration ensuite.
      order: t.priority * 1000 + i,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
  return { created: SEED_TASKS.length, skipped: false };
};

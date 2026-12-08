"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle, ArrowRight, Check, CalendarClock, CheckCircle2, ChevronDown, Megaphone,
  RefreshCw, ServerCrash, Users, XCircle,
} from "lucide-react";
import {
  fetchAppStats, fetchHealthReport, fetchProduitReport, getMetaAds,
  type AppStats, type HealthReport, type ProduitReport, type MetaAdsReport,
} from "@/lib/adminApi";
import { subscribeToArticles, type Article } from "@/lib/firebase";
import { subscribeToSeoKeywords, type SeoKeyword } from "@/lib/seoKeywords";
import { subscribeToPosts, type SocialPost } from "@/lib/socialPosts";
import { subscribeToTasks, type LaunchTask } from "@/lib/launchTasks";
import { subscribeToCreatives, type AdCreative } from "@/lib/adCreatives";
import { classerCreas } from "@/lib/adsClassement";
import { diagnoseAi, isAiProblem } from "@/lib/aiHealth";
import { ACCENT_INK, btn, btnAccent, card, kpiLabel, kpiValue, sectionTitle } from "./ui";
import { CountUp } from "./motion";

/**
 * Le cockpit : ce qui brûle, et ce qui arrive.
 *
 * Les autres onglets répondent chacun à une question précise, mais aucun ne
 * répond à « qu'est-ce que je dois traiter maintenant ». Il fallait ouvrir
 * Santé et Pilotage puis recouper soi-même — donc en pratique on
 * ne le faisait pas, et un incident pouvait durer des semaines sans que
 * personne le voie.
 *
 * Cet onglet n'affiche aucune donnée qui lui soit propre : il relit les trois
 * sources existantes et n'en tire que des alertes actionnables. Toute alerte
 * porte un seuil explicite et un lien vers l'onglet qui la traite — sinon
 * c'est de la décoration, et on réapprend à l'ignorer.
 */

const RED = "#f87171";
const AMBER = "#fbbf24";

type Severity = "down" | "warn" | "info";
type TabId =
  | "pilotage" | "kanban" | "reseaux" | "fichiers" | "sante" | "produit"
  | "acquisition" | "influenceurs" | "analytics" | "blog" | "lancement" | "seo" | "ads";

type Domain = "Technique" | "Produit" | "Marketing" | "Contenu" | "Travail" | "Échéance";

export interface Alert {
  id: string;
  severity: Severity;
  domain: Domain;
  title: string;
  /** Les chiffres qui expliquent l'alerte (ex. le parcours d'achat), s'il y en a. */
  detail?: string;
  /** Ce qu'il faut faire. Une alerte sans geste associé n'en est pas une. */
  action: string;
  goTo?: TabId;
  /** Le texte du bouton : ce qu'il fait, en clair. Par défaut, dérivé de l'onglet. */
  cta?: string;
  /**
   * Empreinte de l'état signalé. « Traité » masque l'alerte tant que
   * l'empreinte ne change pas : une panne qui revient (nouvelle date) ou un
   * chiffre qui bouge la fait réapparaître.
   */
  fingerprint: string;
}

export interface AlertBoard {
  /** Ce qu'il reste à traiter. */
  active: Alert[];
  /** Pannes plus revues depuis 3 jours : très probablement réglées. */
  resolved: Alert[];
}

const SEVERITY_RANK: Record<Severity, number> = { down: 0, warn: 1, info: 2 };
/** À gravité égale, le business passe avant la technique. */
const DOMAIN_RANK: Record<Domain, number> = { Produit: 0, Marketing: 1, Contenu: 2, Travail: 3, "Échéance": 4, Technique: 5 };
const HOUR = 3_600_000;

const SEVERITY_STYLE: Record<Severity, { color: string; icon: React.ReactNode }> = {
  down: { color: RED, icon: <XCircle size={15} /> },
  warn: { color: AMBER, icon: <AlertTriangle size={15} /> },
  info: { color: ACCENT_INK, icon: <CheckCircle2 size={15} /> },
};

const pct = (part: number, whole: number): number =>
  whole > 0 ? Math.round((part / whole) * 100) : 0;

/**
 * Construit la liste d'alertes à partir des trois sources.
 *
 * Les seuils sont ici, en un seul endroit, plutôt que dispersés dans le
 * rendu : ce sont eux qui décident de ce qui remonte, ils méritent d'être
 * lisibles et discutables.
 */
export function buildAlerts(
  stats: AppStats | null,
  health: HealthReport | null,
  produit: ProduitReport | null = null,
  now: number = Date.now(),
): AlertBoard {
  // L'empreinte vaut le titre par défaut : un chiffre qui change fait réapparaître l'alerte.
  const alerts: (Omit<Alert, "fingerprint"> & { fingerprint?: string })[] = [];
  const resolved: Alert[] = [];

  // — Technique : l'IA d'abord, avec sa cause et le geste à faire. Les lignes
  //   génériques du rapport (« 4 échec(s) de génération IA ») ne disaient ni
  //   pourquoi ni quoi faire : le quota Gemini épuisé du 25/09 est passé
  //   inaperçu alors qu'une nouvelle inscrite l'a pris en pleine figure.
  const ai = diagnoseAi(health);
  if (ai) {
    const when = (iso: string | null) =>
      iso ? ` — dernière fois le ${new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}` : "";
    // Le rapport couvre 7 jours glissants : sans tenir compte de l'âge, une
    // panne réglée restait « urgente » une semaine (quota Gemini du 25/09
    // encore en rouge le 28 alors que l'IA répondait).
    ai.causes.forEach((cause) => {
      const ageH = cause.lastSeen ? (now - new Date(cause.lastSeen).getTime()) / HOUR : 0;
      const ageLabel = ageH >= 24 ? ` — plus vu depuis ${Math.floor(ageH / 24)} j` : "";
      const alert: Alert = {
        id: `ai-${cause.kind}`,
        severity: ageH >= 24 ? "warn" : cause.blocking ? "down" : "warn",
        domain: "Technique",
        title: `IA : ${cause.label} (${cause.count}×${when(cause.lastSeen)})${ageLabel}`,
        action: ageH >= 24
          ? `Probablement réglé : plus d'échec depuis ${Math.floor(ageH / 24)} j. Vérifier dans Santé, puis cliquer « C'est réglé ». Pour mémoire : ${cause.action}`
          : cause.action,
        goTo: "sante",
        fingerprint: `${cause.kind}|${cause.lastSeen ?? ""}`,
      };
      if (ageH >= 72) resolved.push({ ...alert, severity: "info" });
      else alerts.push(alert);
    });
    if (ai.latencyWorstMs !== null && ai.latencyWorstMs > 30_000) {
      alerts.push({
        id: "ai-slow",
        severity: "warn",
        domain: "Technique",
        title: `IA : jusqu'à ${Math.round(ai.latencyWorstMs / 1000)} s pour répondre`,
        action: "Au-delà de 30 s, l'utilisateur croit que c'est planté. Regarder la taille des demandes et le modèle (GEMINI_MODEL).",
        goTo: "sante",
      });
    }
  }

  // — Technique : les autres problèmes calculés par la fonction santé.
  if (health) {
    health.problems.filter((p) => !isAiProblem(p)).forEach((problem, i) => {
      alerts.push({
        id: `health-${i}`,
        severity: health.severity === "down" ? "down" : "warn",
        domain: "Technique",
        title: problem,
        action: "Ouvrir Santé pour voir les signatures d'erreur.",
        goTo: "sante",
      });
    });
  }

  // — Produit : des inscrits qui ne reviennent jamais est le symptôme d'un
  //   mur au premier usage, pas d'un problème d'acquisition. Seuil à 50 %
  //   sur au moins 5 inscrits, pour ne pas s'alarmer sur 2 comptes de test.
  if (stats && stats.signups.total >= 5) {
    const share = pct(stats.signups.neverSignedIn, stats.signups.total);
    if (share >= 50) {
      alerts.push({
        id: "never-signed-in",
        severity: "down",
        domain: "Produit",
        title: `${stats.signups.neverSignedIn} inscrits sur ${stats.signups.total} (${share} %) ne sont jamais revenus`,
        action: "Ils ont buté sur quelque chose au premier usage. Vérifier le parcours d'inscription et le paiement.",
        goTo: "pilotage",
      });
    }
  }

  // — Produit : aucune conversion malgré du volume. Payer de l'acquisition
  //   avant d'avoir réglé ça revient à remplir un seau percé.
  // soldSeats ne compte que l'accès à vie : un abonné mensuel ou annuel est
  // pourtant une vente. paidSeats couvre tous les forfaits Polar.
  const paid = stats ? (stats.paidSeats ?? stats.soldSeats) : 0;
  if (stats && stats.signups.total >= 10 && paid === 0) {
    // Où ça coince : on relit le parcours d'achat dans PostHog. Personne n'a
    // vu l'offre, ou tout le monde l'a vue sans cliquer, ou le paiement a été
    // lancé sans aboutir : trois problèmes différents, trois gestes différents.
    const p = produit?.paiement ?? null;
    let detail: string | undefined;
    let action = "Confirmer que le paiement fonctionne de bout en bout avant toute dépense d'acquisition.";
    if (p) {
      detail = `${produit?.days ?? 30} derniers jours : ${p.vues} ont vu l'offre Pro → ${p.clics} ont cliqué → ${p.lances} ont lancé le paiement → ${p.payes} ont payé`
        + (p.echecs > 0 ? ` · ${p.echecs} paiement${p.echecs > 1 ? "s" : ""} en échec` : "");
      if (p.echecs > 0) {
        action = "Des paiements échouent : faire un achat test de bout en bout et lire l'erreur dans Polar.";
      } else if (p.lances > 0) {
        action = "Des paiements ont été lancés sans aboutir : tester l'achat de bout en bout (page Polar, retour dans l'app, passage en Pro).";
      } else if (p.vues > 0) {
        action = "L'offre est vue mais personne ne lance le paiement : c'est le prix ou l'argumentaire de l'offre, pas le paiement.";
      } else {
        action = "Personne n'a encore vu l'offre Pro : la limite gratuite n'est pas atteinte. Montrer l'offre ailleurs que dans le blocage (tableau de bord, e-mails).";
      }
    }
    alerts.push({
      id: "no-conversion",
      severity: "down",
      domain: "Produit",
      title: `${stats.signups.total} inscrits et aucune vente`,
      detail,
      action,
      goTo: p ? "produit" : "pilotage",
      fingerprint: `${stats.signups.total}|${p ? `${p.vues}-${p.clics}-${p.lances}-${p.echecs}` : ""}`,
    });
  }

  // — Marketing : pas un incident, mais l'info qui décide de la semaine.
  if (stats && stats.signups.j7 === 0 && stats.signups.total > 0) {
    alerts.push({
      id: "no-signups-7d",
      severity: "warn",
      domain: "Marketing",
      title: "Aucune inscription depuis 7 jours",
      action: "Relancer la diffusion : les visuels Instagram sont prêts dans Réseaux.",
      goTo: "reseaux",
    });
  }

  const active: Alert[] = alerts
    .map((a) => ({ ...a, fingerprint: a.fingerprint ?? a.title }))
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || DOMAIN_RANK[a.domain] - DOMAIN_RANK[b.domain]);
  return { active, resolved };
}

/** Ce que lisent les onglets de contenu et de travail (Firestore + Meta). */
export interface WorkSources {
  articles: Article[] | null;
  keywords: SeoKeyword[] | null;
  posts: SocialPost[] | null;
  tasks: LaunchTask[] | null;
  creas: AdCreative[] | null;
  meta: MetaAdsReport | null;
}

/** Le blog automatique publie tous les 2 jours : 4 jours sans article = il a sauté deux passages. */
const BLOG_SILENCE_DAYS = 4;
/** Une place perdue de 5 rangs ou plus en un export, c'est une page qui décroche. */
const SEO_DROP = 5;

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);
const daysBetween = (fromIso: string, now: number) =>
  Math.floor((now - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/**
 * Les alertes des onglets qui n'avaient pas de voix dans le Cockpit : blog,
 * réseaux, SEO, pubs et tâches. Même règle que buildAlerts : un seuil écrit
 * ici, un geste, un lien vers l'onglet qui le traite.
 */
export function buildWorkAlerts(src: WorkSources, now: number = Date.now()): Alert[] {
  const out: Alert[] = [];
  const today = isoDay(now);
  const push = (a: Omit<Alert, "fingerprint"> & { fingerprint?: string }) =>
    out.push({ ...a, fingerprint: a.fingerprint ?? a.title });

  // — Blog : le robot publie tous les 2 jours. S'il se tait, rien ne le dit.
  if (src.articles && src.articles.length > 0) {
    const last = src.articles.filter((a) => a.published && a.date <= today).map((a) => a.date).sort().pop();
    const silence = last ? daysBetween(last, now) : null;
    if (silence !== null && silence >= BLOG_SILENCE_DAYS) {
      push({
        id: "blog-silence",
        cta: "Ouvrir le blog",
        severity: "warn",
        domain: "Contenu",
        title: `Blog : aucun article publié depuis ${silence} jours`,
        action: "Le blog automatique publie tous les 2 jours : vérifier qu'il tourne toujours sur le Mac, ou publier un brouillon.",
        goTo: "blog",
        fingerprint: last,
      });
    }
  }

  // — Réseaux : un envoi raté, ou un post daté du passé qui n'est jamais parti.
  if (src.posts) {
    const failed = src.posts.filter((p) => p.status !== "published" && (p.publishError || p.blotatoStatus === "failed"));
    if (failed.length > 0) {
      push({
        id: "social-failed",
        cta: "Voir les posts ratés",
        severity: "down",
        domain: "Contenu",
        title: `Réseaux : ${plural(failed.length, "post n'est pas parti", "posts ne sont pas partis")}`,
        detail: failed.slice(0, 3).map((p) => `${p.date} · ${p.channel}${p.publishError ? ` · ${p.publishError.slice(0, 80)}` : ""}`).join("\n"),
        action: "Ouvrir le post dans Réseaux, lire l'erreur et le reprogrammer.",
        goTo: "reseaux",
        fingerprint: failed.map((p) => p.id).sort().join(","),
      });
    }
    const late = src.posts.filter((p) =>
      p.date < today && p.status !== "published" && !p.scheduledVia && !failed.includes(p) && p.status !== "draft");
    if (late.length > 0) {
      push({
        id: "social-late",
        cta: "Voir les posts en retard",
        severity: "warn",
        domain: "Contenu",
        title: `Réseaux : ${plural(late.length, "post prêt est resté", "posts prêts sont restés")} sans publication`,
        action: "Leur date est passée : les publier, les programmer ou les redater dans Réseaux.",
        goTo: "reseaux",
        fingerprint: late.map((p) => p.id).sort().join(","),
      });
    }
    const horizon = isoDay(now + 7 * 86_400_000);
    const upcoming = src.posts.filter((p) => p.date >= today && p.date <= horizon && p.status !== "draft");
    if (src.posts.length > 0 && upcoming.length === 0) {
      push({
        id: "social-empty-week",
        cta: "Ouvrir le calendrier",
        severity: "warn",
        domain: "Contenu",
        title: "Réseaux : rien de prêt pour les 7 prochains jours",
        action: "Le calendrier est vide : importer le prochain lot de posts dans Réseaux.",
        goTo: "reseaux",
        fingerprint: today,
      });
    }
  }

  // — SEO : les mots-clés qui décrochent depuis le dernier export.
  if (src.keywords) {
    const drops = src.keywords.filter((k) =>
      typeof k.position === "number" && typeof k.previousPosition === "number" && k.position - k.previousPosition >= SEO_DROP);
    if (drops.length > 0) {
      push({
        id: "seo-drops",
        cta: "Voir les mots-clés",
        severity: "warn",
        domain: "Contenu",
        title: `SEO : ${plural(drops.length, "mot-clé perd", "mots-clés perdent")} ${SEO_DROP} places ou plus`,
        detail: drops.slice(0, 4).map((k) => `« ${k.keyword} » : ${k.previousPosition} → ${k.position}`).join("\n"),
        action: "Relire la page cible : contenu concurrent plus récent, page modifiée, ou titre à retravailler.",
        goTo: "seo",
        fingerprint: drops.map((k) => `${k.id}:${k.position}`).sort().join(","),
      });
    }
  }

  // — Pubs : une créa qui coûte sans rapporter, ou une pub refusée par Meta.
  if (src.meta?.configured && src.creas) {
    const ads = (src.meta.ads ?? []).filter((a) => a.status !== "ARCHIVED" && a.status !== "DELETED");
    const { lignes } = classerCreas(src.creas, ads, now);
    const toCut = lignes.filter((l) => l.verdict === "couper" && l.statut === "diffusion");
    if (toCut.length > 0) {
      push({
        id: "ads-cut",
        cta: "Voir les créas à couper",
        severity: "warn",
        domain: "Marketing",
        title: `Ads : ${plural(toCut.length, "créa à couper tourne", "créas à couper tournent")} encore`,
        detail: toCut.slice(0, 3).map((l) => `${l.titre} · ${Math.round(l.spend)} € dépensés`).join("\n"),
        action: "Elles dépensent sans résultat au critère commun : les mettre en pause dans Meta.",
        goTo: "ads",
        fingerprint: toCut.map((l) => l.key).sort().join(","),
      });
    }
    const problems = lignes.filter((l) => l.statut === "probleme");
    if (problems.length > 0) {
      push({
        id: "ads-problem",
        cta: "Voir les pubs bloquées",
        severity: "down",
        domain: "Marketing",
        title: `Ads : ${plural(problems.length, "pub bloquée", "pubs bloquées")} par Meta`,
        action: "Refusée ou en erreur de diffusion : ouvrir Ads pour voir laquelle, puis corriger dans le gestionnaire Meta.",
        goTo: "ads",
        fingerprint: problems.map((l) => l.key).sort().join(","),
      });
    }
  }

  // — Tâches : ce qui est bloqué, côté humain comme côté agent.
  if (src.tasks) {
    const open = src.tasks.filter((t) => t.column !== "done");
    const blocked = open.filter((t) => t.column === "blocked" || t.agent?.status === "bloque");
    if (blocked.length > 0) {
      push({
        id: "tasks-blocked",
        cta: "Voir les cartes bloquées",
        severity: "warn",
        domain: "Travail",
        title: `Tâches : ${plural(blocked.length, "carte bloquée", "cartes bloquées")}`,
        detail: blocked.slice(0, 4).map((t) => `${t.title}${t.blockedBy ? ` (attend : ${t.blockedBy})` : t.agent?.note ? ` (${t.agent.note.slice(0, 80)})` : ""}`).join("\n"),
        action: "Lever le blocage ou trancher : souvent, c'est une décision ou un accès qui t'attend.",
        goTo: "kanban",
        fingerprint: blocked.map((t) => t.id).sort().join(","),
      });
    }
    const review = open.filter((t) => t.column === "review" || t.agent?.status === "pr");
    if (review.length > 0) {
      push({
        id: "tasks-review",
        cta: "Relire les cartes",
        severity: "info",
        domain: "Travail",
        title: `Tâches : ${plural(review.length, "carte attend", "cartes attendent")} ta relecture`,
        action: "Un agent a fini : relire et passer la carte en « Fait ».",
        goTo: "kanban",
        fingerprint: review.map((t) => t.id).sort().join(","),
      });
    }
  }

  return out;
}

function Kpi({ label, value, sub }: { label: string; value: React.ReactNode; sub?: string }) {
  return (
    <div className={`${card} p-4`}>
      <p className={kpiLabel}>{label}</p>
      <p className={`${kpiValue} mt-3`}><CountUp value={value} /></p>
      {sub && <p className="text-[11px] mt-1.5 text-slate-500">{sub}</p>}
    </div>
  );
}

function Section({
  title, icon, children, onGoTo, goToLabel,
}: {
  title: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  onGoTo?: () => void;
  goToLabel?: string;
}) {
  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h2 className={`${sectionTitle} flex items-center gap-2`}>
          <span className="text-slate-400">{icon}</span>
          {title}
        </h2>
        {onGoTo && (
          <button onClick={onGoTo} className={btn}>
            {goToLabel} <ArrowRight size={13} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

const DISMISS_KEY = "robi-admin-cockpit-traite";

/** Le bouton d'une alerte dit où il mène, pas seulement « Ouvrir ». */
const CTA_BY_TAB: Record<TabId, string> = {
  pilotage: "Voir les chiffres", kanban: "Ouvrir les tâches", reseaux: "Ouvrir les réseaux",
  fichiers: "Ouvrir les fichiers", sante: "Voir le détail", produit: "Voir le parcours d'achat",
  acquisition: "Ouvrir les prospects", influenceurs: "Ouvrir les influenceurs", analytics: "Voir les visites",
  blog: "Ouvrir le blog", lancement: "Ouvrir les relances", seo: "Voir les mots-clés", ads: "Ouvrir les pubs",
};

const SEVERITY_LABEL: Record<Severity, string> = { down: "Urgent", warn: "À regarder", info: "Pour info" };

export function AlertRow({
  alert: a, onNavigate, onDismiss, restoreLabel,
}: {
  alert: Alert;
  onNavigate?: (tab: TabId) => void;
  onDismiss?: () => void;
  restoreLabel?: string;
}) {
  const color = SEVERITY_STYLE[a.severity].color;
  return (
    <li className={`${card} p-5 border-l-[3px] h-full flex flex-col`} style={{ borderLeftColor: color }}>
      <div className="flex items-center gap-2 text-[11px] font-semibold">
        <span className="inline-flex items-center gap-1" style={{ color }}>
          {SEVERITY_STYLE[a.severity].icon} {SEVERITY_LABEL[a.severity]}
        </span>
        <span className="text-slate-300">·</span>
        <span className="text-slate-400">{a.domain}</span>
      </div>
      <p className="text-[16px] font-bold text-slate-900 mt-2 leading-snug">{a.title}</p>
      {a.detail && (
        <p className="text-[12.5px] text-slate-600 mt-2 tabular-nums whitespace-pre-line">{a.detail}</p>
      )}
      <p className="text-[13px] text-slate-500 mt-2 leading-relaxed">
        <span className="font-semibold text-slate-700">À faire : </span>{a.action}
      </p>
      <div className="flex flex-wrap items-center gap-2 mt-auto pt-4">
        {a.goTo && onNavigate && (
          <button onClick={() => onNavigate(a.goTo!)} className={btnAccent}>
            {a.cta ?? CTA_BY_TAB[a.goTo]} <ArrowRight size={14} />
          </button>
        )}
        {onDismiss && (
          <button onClick={onDismiss} className={btn} title={restoreLabel ? undefined : "Masquer tant que rien ne change"}>
            {restoreLabel ?? (<><Check size={13} /> C&apos;est réglé</>)}
          </button>
        )}
      </div>
    </li>
  );
}

const CockpitTab: React.FC<{ onNavigate?: (tab: TabId) => void }> = ({ onNavigate }) => {
  const [stats, setStats] = useState<AppStats | null>(null);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [produit, setProduit] = useState<ProduitReport | null>(null);
  const [showDismissed, setShowDismissed] = useState(false);
  const [showResolved, setShowResolved] = useState(false);
  // Alertes marquées « Traité » : id → empreinte au moment du clic. Rangé dans
  // ce navigateur (l'admin n'a qu'un utilisateur) ; si l'état signalé change,
  // l'empreinte diffère et l'alerte revient d'elle-même.
  const [dismissed, setDismissed] = useState<Record<string, string>>(() => {
    if (typeof window === "undefined") return {};
    try { return JSON.parse(localStorage.getItem(DISMISS_KEY) || "{}"); } catch { return {}; }
  });
  const saveDismissed = (next: Record<string, string>) => {
    setDismissed(next);
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify(next)); } catch { /* stockage indisponible : masqué pour la session */ }
  };
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);
  const [work, setWork] = useState<WorkSources>({ articles: null, keywords: null, posts: null, tasks: null, creas: null, meta: null });

  // Contenu et travail : lus en direct dans Firestore, comme dans leurs onglets.
  useEffect(() => {
    const set = <K extends keyof WorkSources>(k: K) => (v: WorkSources[K]) => setWork((w) => ({ ...w, [k]: v }));
    const quiet = () => { /* une source muette n'empêche pas les autres */ };
    const unsubs = [
      subscribeToArticles(set("articles"), quiet),
      subscribeToSeoKeywords(set("keywords"), quiet),
      subscribeToPosts(set("posts"), quiet),
      subscribeToTasks(set("tasks"), quiet),
      subscribeToCreatives(set("creas"), quiet),
    ];
    return () => unsubs.forEach((u) => u());
  }, []);

  /**
   * Chaque source est chargée indépendamment : si l'une tombe, le cockpit
   * affiche quand même les autres. Un tableau de bord de supervision qui
   * devient aveugle dès qu'une brique tousse manque son objet.
   *
   * `apply` est séparé de la commande de chargement pour que l'effet de
   * montage n'appelle aucun setState de façon synchrone — ce que React
   * déconseille, parce que cela déclenche un rendu en cascade.
   */
  const apply = useCallback((
    results: PromiseSettledResult<unknown>[],
  ) => {
    const [s, h, pr, m] = results;
    const failed: string[] = [];
    if (s.status === "fulfilled") setStats(s.value as AppStats); else failed.push("Statistiques");
    if (h.status === "fulfilled") setHealth(h.value as HealthReport); else failed.push("Santé");
    // PostHog complète l'alerte « aucune vente » ; son absence ne mérite pas d'avertissement.
    if (pr.status === "fulfilled") setProduit(pr.value as ProduitReport);
    // Meta sert aux alertes pubs ; sans jeton, l'onglet Ads le dit déjà.
    if (m.status === "fulfilled") setWork((w) => ({ ...w, meta: m.value as MetaAdsReport }));
    setErrors(failed);
    setLoading(false);
  }, []);

  const fetchAll = () => Promise.allSettled([
    fetchAppStats(), fetchHealthReport(7), fetchProduitReport(30), getMetaAds("7"),
  ]);

  /** Rafraîchissement manuel : déclenché par un geste, pas par un rendu. */
  const refresh = useCallback(async () => {
    setLoading(true);
    apply(await fetchAll());
  }, [apply]);

  useEffect(() => {
    // `loading` vaut déjà true au premier rendu : rien à poser avant l'await.
    let cancelled = false;
    void (async () => {
      const results = await fetchAll();
      if (!cancelled) apply(results);
    })();
    return () => { cancelled = true; };
  }, [apply]);

  const board = useMemo(() => {
    const b = buildAlerts(stats, health, produit);
    const active = [...b.active, ...buildWorkAlerts(work)]
      .sort((x, y) => SEVERITY_RANK[x.severity] - SEVERITY_RANK[y.severity] || DOMAIN_RANK[x.domain] - DOMAIN_RANK[y.domain]);
    return { ...b, active };
  }, [stats, health, produit, work]);
  const alerts = board.active.filter((a) => dismissed[a.id] !== a.fingerprint);
  const dismissedAlerts = board.active.filter((a) => dismissed[a.id] === a.fingerprint);
  const blocking = alerts.filter((a) => a.severity === "down").length;
  const paidCount = stats ? (stats.paidSeats ?? stats.soldSeats) : null;

  return (
    <div className="space-y-8">
      {/* Urgences */}
      <section>
        {/* Le titre dit combien, la liste juste dessous dit quoi : plus de
            « 1 point à surveiller » seul, sans savoir lequel. */}
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className={`${sectionTitle} flex items-center gap-2`}>
            <span style={{ color: blocking ? RED : alerts.length ? AMBER : ACCENT_INK }}>
              {blocking ? <XCircle size={16} /> : alerts.length ? <AlertTriangle size={16} /> : <CheckCircle2 size={16} />}
            </span>
            {loading && alerts.length === 0
              ? "On regarde…"
              : alerts.length === 0
                ? "Rien à faire aujourd'hui"
                : `${alerts.length} chose${alerts.length > 1 ? "s" : ""} à faire${blocking ? `, dont ${blocking} urgente${blocking > 1 ? "s" : ""}` : ""}`}
          </h2>
          <button onClick={() => void refresh()} disabled={loading} className={btn} title="Relire toutes les sources">
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} /> Actualiser
          </button>
        </div>
        {errors.length > 0 && (
          <p className="text-[12px] text-slate-500 mb-3">Pas pu lire : {errors.join(", ")}. Le reste est à jour.</p>
        )}
        {alerts.length === 0 ? (
          <div className={`${card} p-6 text-center`}>
            <CheckCircle2 size={22} className="mx-auto mb-2" style={{ color: ACCENT_INK }} />
            <p className="text-sm font-bold text-slate-700">
              {loading ? "Chargement…" : "Tout va bien"}
            </p>
            <p className="text-[12px] text-slate-500 mt-1">
              Ventes, santé de l&apos;app, blog, réseaux, SEO, pubs et tâches sont surveillés.
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            {alerts.map((a) => (
              <AlertRow
                key={a.id}
                alert={a}
                onNavigate={onNavigate}
                onDismiss={() => saveDismissed({ ...dismissed, [a.id]: a.fingerprint })}
              />
            ))}
          </ul>
        )}

        {dismissedAlerts.length > 0 && (
          <div className="mt-3">
            <button onClick={() => setShowDismissed((v) => !v)} className="text-[12px] font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1">
              <ChevronDown size={13} className={`transition-transform ${showDismissed ? "rotate-180" : ""}`} />
              {dismissedAlerts.length} marquée{dismissedAlerts.length > 1 ? "s" : ""} « C&apos;est réglé »
            </button>
            {showDismissed && (
              <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start mt-2 opacity-70">
                {dismissedAlerts.map((a) => (
                  <AlertRow
                    key={a.id}
                    alert={a}
                    onNavigate={onNavigate}
                    restoreLabel="Réafficher"
                    onDismiss={() => {
                      const next = { ...dismissed };
                      delete next[a.id];
                      saveDismissed(next);
                    }}
                  />
                ))}
              </ul>
            )}
          </div>
        )}

        {board.resolved.length > 0 && (
          <div className="mt-3">
            <button onClick={() => setShowResolved((v) => !v)} className="text-[12px] font-semibold text-slate-500 hover:text-slate-800 flex items-center gap-1">
              <ChevronDown size={13} className={`transition-transform ${showResolved ? "rotate-180" : ""}`} />
              Réglé récemment ({board.resolved.length}) · plus vu depuis 3 jours
            </button>
            {showResolved && (
              <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start mt-2 opacity-70">
                {board.resolved.map((a) => <AlertRow key={a.id} alert={a} onNavigate={onNavigate} />)}
              </ul>
            )}
          </div>
        )}
      </section>

      {/* Marketing */}
      <Section
        title="Marketing"
        icon={<Megaphone size={16} />}
        onGoTo={onNavigate && (() => onNavigate("acquisition"))}
        goToLabel="Acquisition"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="Inscrits (7 j)" value={stats?.signups.j7 ?? "—"} sub={`${stats?.signups.j30 ?? "—"} sur 30 j`} />
          <Kpi label="Total inscrits" value={stats?.signups.total ?? "—"} />
          <Kpi label="Ventes" value={paidCount ?? "—"} sub="comptes payants, tous forfaits" />
          <Kpi
            label="Conversion"
            value={stats ? `${stats.conversionRate} %` : "—"}
            sub="inscrits devenus Pro"
          />
        </div>
      </Section>

      {/* Produit */}
      <Section
        title="Produit"
        icon={<Users size={16} />}
        onGoTo={onNavigate && (() => onNavigate("pilotage"))}
        goToLabel="Pilotage"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="Actifs (7 j)" value={stats?.active.j7 ?? "—"} />
          <Kpi label="Activation" value={stats ? `${stats.activationRate} %` : "—"} sub="ont créé un document" />
          <Kpi
            label="Jamais revenus"
            value={stats?.signups.neverSignedIn ?? "—"}
            sub={stats ? `${pct(stats.signups.neverSignedIn, stats.signups.total)} % des inscrits` : undefined}
          />
          <Kpi label="Documents" value={stats?.documents.total ?? "—"} sub={`${stats?.avgDocsPerUser ?? "—"} par compte`} />
        </div>
      </Section>

      {/* Technique */}
      <Section
        title="Technique"
        icon={<ServerCrash size={16} />}
        onGoTo={onNavigate && (() => onNavigate("sante"))}
        goToLabel="Santé"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi label="Plantages client" value={health?.clientErrors.total ?? "—"} sub={health ? `${health.clientErrors.affectedUsers} utilisateurs` : undefined} />
          <Kpi
            label="Échecs IA"
            value={health?.aiFailures.total ?? "—"}
            sub={health?.aiPerformance ? `sur ${health.aiPerformance.calls} appels · 7 j` : "sur 7 jours"}
          />
          <Kpi
            label="Emails en échec"
            value={health?.emails.failureRate != null ? `${health.emails.failureRate} %` : "—"}
            sub={health?.emails.sent != null ? `${health.emails.sent} envoyés` : undefined}
          />
          <Kpi
            label="Dernier cron"
            value={health?.cron.staleHours != null ? `${health.cron.staleHours} h` : "—"}
            sub="depuis la dernière exécution"
          />
        </div>
      </Section>

      {/* Fraîcheur des données */}
      <Section
        title="Données"
        icon={<CalendarClock size={16} />}
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Kpi
            label="Données arrêtées au"
            value={stats?.computedAt ? new Date(stats.computedAt).toLocaleDateString("fr-FR") : "—"}
            sub={stats?.computedAt ? new Date(stats.computedAt).toLocaleTimeString("fr-FR", { timeStyle: "short" }) : undefined}
          />
        </div>
      </Section>
    </div>
  );
};

export default CockpitTab;

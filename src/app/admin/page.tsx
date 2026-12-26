"use client";

import React, { useCallback, useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { BarChart2, FileText, LogOut, ArrowUpRight, RefreshCw, Gauge, HeartPulse, Menu, X, Target, Megaphone, ListChecks, FolderOpen, CalendarDays, Compass, TrendingDown, Search, Wallet, BadgeEuro, Settings } from "lucide-react";
import {
  auth, onAuthStateChanged, signInWithGoogle, signOut, isAllowedEmail, firebaseReady,
  subscribeToArticles, subscribeToVisits, type Article, type VisitStats, type User,
} from "@/lib/firebase";
import { markInternalDevice } from "@/lib/internalTraffic";
import { subscribeToSeoKeywords, type SeoKeyword } from "@/lib/seoKeywords";
import CockpitTab from "@/components/admin/CockpitTab";
import ThemePicker from "@/components/admin/ThemePicker";
import ModeToggle from "@/components/admin/ModeToggle";
import { Toaster } from "@/components/admin/toast";
import { focusRing } from "@/components/admin/ui";

// Seul le Cockpit part avec la page : les autres onglets se téléchargent à
// l'ouverture, puis d'avance au repos (une admin restée ouverte pendant une
// mise en ligne garde ainsi ses anciens fichiers).
const loadPilotage = () => import("@/components/admin/PilotageTab");
const loadDepenses = () => import("@/components/admin/DepensesTab");
const loadKanban = () => import("@/components/admin/KanbanTab");
const loadReseaux = () => import("@/components/admin/ReseauxTab");
const loadAds = () => import("@/components/admin/AdsTab");
const loadFichiers = () => import("@/components/admin/FichiersTab");
const loadSante = () => import("@/components/admin/SanteTab");
const loadProduit = () => import("@/components/admin/ProduitTab");
const loadAcquisition = () => import("@/components/admin/AcquisitionTab");
const loadLancement = () => import("@/components/admin/LancementTab");
const loadInfluenceurs = () => import("@/components/admin/InfluenceursTab");
const loadAnalytics = () => import("@/components/admin/AnalyticsTab");
const loadSeo = () => import("@/components/admin/SeoTab");
const loadBlog = () => import("@/components/admin/BlogTab");
const loadReglages = () => import("@/components/admin/ReglagesTab");
const PilotageTab = dynamic(loadPilotage, { ssr: false });
const DepensesTab = dynamic(loadDepenses, { ssr: false });
const KanbanTab = dynamic(loadKanban, { ssr: false });
const ReseauxTab = dynamic(loadReseaux, { ssr: false });
const AdsTab = dynamic(loadAds, { ssr: false });
const FichiersTab = dynamic(loadFichiers, { ssr: false });
const SanteTab = dynamic(loadSante, { ssr: false });
const ProduitTab = dynamic(loadProduit, { ssr: false });
const AcquisitionTab = dynamic(loadAcquisition, { ssr: false });
const LancementTab = dynamic(loadLancement, { ssr: false });
const InfluenceursTab = dynamic(loadInfluenceurs, { ssr: false });
const AnalyticsTab = dynamic(loadAnalytics, { ssr: false });
const SeoTab = dynamic(loadSeo, { ssr: false });
const BlogTab = dynamic(loadBlog, { ssr: false });
const ReglagesTab = dynamic(loadReglages, { ssr: false });

type Tab = "cockpit" | "pilotage" | "depenses" | "kanban" | "reseaux" | "ads" | "fichiers" | "sante" | "produit" | "acquisition" | "influenceurs" | "analytics" | "seo" | "blog" | "lancement" | "reglages";

const TABS: readonly Tab[] = ["cockpit", "pilotage", "depenses", "kanban", "reseaux", "ads", "fichiers", "sante", "produit", "acquisition", "influenceurs", "analytics", "seo", "blog", "lancement", "reglages"];

/** « Relances » n'est plus un onglet : son interrupteur vit en bas d'Acquisition.
 *  Un ancien lien `#lancement` (ou le Cockpit) y mène encore. */
const normalizeTab = (t: string | null | undefined): Tab | null => {
  if (!t || !(TABS as readonly string[]).includes(t)) return null;
  return t === "lancement" ? "acquisition" : (t as Tab);
};

const TAB_LOADERS: Partial<Record<Tab, (() => Promise<unknown>)[]>> = {
  pilotage: [loadPilotage],
  depenses: [loadDepenses],
  kanban: [loadKanban],
  reseaux: [loadReseaux],
  ads: [loadAds],
  fichiers: [loadFichiers],
  sante: [loadSante],
  produit: [loadProduit],
  acquisition: [loadAcquisition, loadLancement],
  influenceurs: [loadInfluenceurs],
  analytics: [loadAnalytics],
  seo: [loadSeo],
  blog: [loadBlog],
  reglages: [loadReglages],
};
const preload = (tab: Tab) => TAB_LOADERS[tab]?.forEach((load) => load().catch(() => { /* rechargé à l'ouverture */ }));

const LAST_TAB_KEY = "robi-admin-onglet";

const EMPTY_VISITS: VisitStats = {
  today: 0, week: 0, prevWeek: 0, month: 0, days: [], byPage: [], bySource: [],
};

const ICON = { size: 16, strokeWidth: 1.75 } as const;

// ─── Auth screen ───────────────────────────────────────────
function AuthScreen() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogle = async () => {
    setLoading(true);
    setError(null);
    const { ok, error: err } = await signInWithGoogle();
    if (!ok && err) setError(err);
    setLoading(false);
  };

  return (
    <div className="a-root a-shell min-h-screen flex items-center justify-center px-4">
      <div className="a-card a-rise w-full max-w-[340px] p-8">
        <div className="flex flex-col items-center mb-8">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="Robi AI" className="w-11 h-11 mb-4" />
          <p className="text-[17px] font-bold tracking-[-0.02em] text-slate-900">Robi AI</p>
          <p className="a-mono text-[10.5px] uppercase tracking-[0.14em] mt-1 text-slate-400">Admin</p>
        </div>
        <button
          onClick={handleGoogle}
          disabled={loading}
          className={`w-full flex items-center justify-center gap-3 py-2.5 px-4 rounded-lg font-semibold text-[14px] bg-[var(--a-surface)] text-slate-900 border border-slate-200 hover:bg-slate-900/[0.03] hover:border-slate-300 active:scale-[0.98] transition disabled:opacity-50 ${focusRing}`}
        >
          {loading ? (
            <RefreshCw size={16} className="animate-spin text-slate-400" />
          ) : (
            <svg width="18" height="18" viewBox="0 0 48 48">
              <path fill="#FFC107" d="M43.6 20H24v8h11.3C33.6 33.1 29.3 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.7 1.1 7.8 2.9l5.7-5.7C34.1 6.5 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.7-.4-4z" />
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.5 16.1 18.9 13 24 13c3 0 5.7 1.1 7.8 2.9l5.7-5.7C34.1 6.5 29.3 4 24 4 16.3 4 9.7 8.4 6.3 14.7z" />
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-1.9 13.5-5.1l-6.2-5.2C29.3 35.3 26.8 36 24 36c-5.2 0-9.6-2.9-11.3-7.1l-6.5 5C9.5 39.4 16.3 44 24 44z" />
              <path fill="#1976D2" d="M43.6 20H24v8h11.3c-.8 2.4-2.4 4.4-4.4 5.8l6.2 5.2C41.5 35.4 44 30.1 44 24c0-1.3-.1-2.7-.4-4z" />
            </svg>
          )}
          {loading ? "Connexion…" : "Continuer avec Google"}
        </button>
        {error && <p className="text-xs text-red-600 text-center mt-4">{error}</p>}
        <p className="text-[11px] text-center mt-6 text-slate-400">Accès réservé aux admins autorisés</p>
      </div>
    </div>
  );
}

// ─── Dashboard ─────────────────────────────────────────────
export default function AdminPage() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  // Le Cockpit d'abord : c'est la page qui dit quoi traiter. Ensuite on
  // rouvre l'onglet du lien (#seo) ou, à défaut, le dernier consulté.
  // Lu au premier rendu : la page affiche d'abord le chargement de la
  // connexion, qui ne dépend pas de l'onglet, donc rien ne diffère du serveur.
  const [tab, setTabState] = useState<Tab>(() => {
    if (typeof window === "undefined") return "cockpit";
    let saved: string | null = null;
    try { saved = localStorage.getItem(LAST_TAB_KEY); } catch { /* navigation privée */ }
    return normalizeTab(window.location.hash.slice(1)) ?? normalizeTab(saved) ?? "cockpit";
  });
  const [menuOpen, setMenuOpen] = useState(false);

  const setTab = useCallback((t: Tab) => {
    const next = normalizeTab(t) ?? "cockpit";
    setTabState(next);
    setMenuOpen(false);
    try { localStorage.setItem(LAST_TAB_KEY, next); } catch { /* navigation privée */ }
    // Chaque onglet a son adresse : un agent ou un message peut pointer
    // directement vers robi-app.com/admin#seo.
    if (window.location.hash !== `#${next}`) history.replaceState(null, "", `#${next}`);
  }, []);

  // Un lien #seo suivi alors que l'admin est déjà ouverte.
  useEffect(() => {
    const onHash = () => {
      const t = normalizeTab(window.location.hash.slice(1));
      if (t) setTabState(t);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Le tiroir du téléphone se ferme avec Échap.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);
  const [articles, setArticles] = useState<Article[]>([]);
  const [visits, setVisits] = useState<VisitStats>(EMPTY_VISITS);
  const [seoKeywords, setSeoKeywords] = useState<SeoKeyword[]>([]);

  useEffect(() => {
    if (!firebaseReady) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, (u) => {
      const admin = !!u && isAllowedEmail(u.email);
      // Un appareil qui ouvre l'admin est un appareil de l'équipe : ses
      // visites du site ne comptent plus dans les statistiques.
      if (admin) markInternalDevice();
      setUser(admin ? u : null);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  const loggedIn = !!user;

  // L'onglet rouvert se télécharge pendant que la connexion se vérifie.
  useEffect(() => { preload(tab); }, [tab]);

  useEffect(() => {
    if (!loggedIn) return;
    const all = () => TABS.forEach(preload);
    // Safari n'a pas requestIdleCallback.
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(all, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const id = globalThis.setTimeout(all, 2000);
    return () => globalThis.clearTimeout(id);
  }, [loggedIn]);

  // 30 jours de visites : lus seulement quand un onglet les affiche.
  const [visitesVoulues, setVisitesVoulues] = useState(false);
  useEffect(() => {
    if (tab === "pilotage" || tab === "analytics") setVisitesVoulues(true);
  }, [tab]);
  useEffect(() => {
    if (!loggedIn || !visitesVoulues) return;
    return subscribeToVisits(setVisits);
  }, [loggedIn, visitesVoulues]);

  useEffect(() => {
    if (!loggedIn) return;
    const unsubArticles = subscribeToArticles(setArticles);
    const unsubSeo = subscribeToSeoKeywords(setSeoKeywords);
    return () => {
      unsubArticles();
      unsubSeo();
    };
  }, [loggedIn]);

  if (!authReady) {
    return (
      <div className="a-root a-shell min-h-screen flex items-center justify-center text-slate-400">
        <RefreshCw size={20} className="animate-spin" />
      </div>
    );
  }
  if (!firebaseReady) {
    return (
      <div className="a-root a-shell min-h-screen flex items-center justify-center px-6">
        <div className="max-w-md text-center text-slate-600 space-y-3">
          <p className="font-bold text-lg text-slate-900">Firebase non configuré</p>
          <p className="text-sm">
            Ajoute les variables <code className="a-mono text-[var(--admin-ink)]">NEXT_PUBLIC_FIREBASE_*</code> dans
            ton <code className="a-mono">.env.local</code> (voir <code className="a-mono">.env.example</code>) puis recharge.
          </p>
        </div>
      </div>
    );
  }
  if (!loggedIn) return <AuthScreen />;

  // `slate-900` suit le mode (voir globals.css) : le même survol fonce en
  // clair et éclaire en sombre.
  const navItem = "text-slate-500 font-medium hover:text-slate-900 hover:bg-slate-900/[0.04]";
  const navActive = "a-nav-active text-slate-900 font-semibold";

  type NavItem = { id: Tab; label: string; icon: React.ReactNode; badge?: number };
  // Quatre sections, comme les admins Socle IA et Impulse : on cherche un
  // onglet par famille, pas dans une liste de quinze.
  const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
    { label: "Piloter", items: [
      { id: "cockpit", label: "Cockpit", icon: <Compass {...ICON} /> },
      { id: "pilotage", label: "Pilotage", icon: <Gauge {...ICON} /> },
      { id: "produit", label: "Produit", icon: <TrendingDown {...ICON} /> },
      { id: "sante", label: "Santé", icon: <HeartPulse {...ICON} /> },
      { id: "depenses", label: "Dépenses", icon: <Wallet {...ICON} /> },
    ] },
    { label: "Acquérir", items: [
      { id: "acquisition", label: "Acquisition", icon: <Target {...ICON} /> },
      { id: "influenceurs", label: "Influenceurs", icon: <Megaphone {...ICON} /> },
      { id: "ads", label: "Ads", icon: <BadgeEuro {...ICON} /> },
    ] },
    { label: "Contenu", items: [
      { id: "reseaux", label: "Réseaux", icon: <CalendarDays {...ICON} /> },
      { id: "blog", label: "Blog", icon: <FileText {...ICON} />, badge: articles.filter((a) => !a.published).length || undefined },
      { id: "seo", label: "SEO", icon: <Search {...ICON} />, badge: seoKeywords.filter((k) => k.status === "a-travailler").length || undefined },
      { id: "analytics", label: "Analytics", icon: <BarChart2 {...ICON} /> },
    ] },
    { label: "Travail", items: [
      { id: "kanban", label: "Tâches", icon: <ListChecks {...ICON} /> },
      { id: "fichiers", label: "Fichiers", icon: <FolderOpen {...ICON} /> },
      { id: "reglages", label: "Réglages", icon: <Settings {...ICON} /> },
    ] },
  ];
  const NAV = NAV_GROUPS.flatMap((g) => g.items);

  const subtitle: Record<Tab, string> = {
    cockpit: "Ce qui brûle et ce qui arrive, toutes sections confondues",
    pilotage: "Inscriptions, activation, usage et funnel — agrégats uniquement",
    depenses: "Ce que Robi coûte : consommation IA mesurée, factures saisies",
    kanban: "Le backlog du lancement, colonne par colonne",
    reseaux: "Calendrier éditorial : posts, visuels et statuts",
    ads: "Les créas, ce qui tourne sur Meta, ce que ça coûte et rapporte",
    fichiers: "Le dossier de travail partagé avec Claude",
    produit: "Le tunnel et les bugs, lus dans PostHog",
    sante: "Ce qui casse en silence : emails, plantages, IA, crons",
    acquisition: "Prospects, séquence de relance, envoi des emails et relances des inscrits",
    influenceurs: "Codes promo, ventes attribuées et commissions dues",
    analytics: `${visits.month} visites ce mois · ${visits.bySource.length} sources détectées`,
    seo: seoKeywords.length
      ? `${seoKeywords.length} mots-clés suivis · ${seoKeywords.filter((k) => typeof k.position === "number" && k.position <= 10).length} en page 1`
      : "Ce qu'on vise, où on ranke, quelle page doit ranker",
    blog: `${articles.filter((a) => a.published).length} publiés · ${articles.filter((a) => !a.published).length} brouillons`,
    lancement: "Relances e-mail des inscrits",
    reglages: "Comptes de réseaux sociaux branchés",
  };

  const navButton = (t: NavItem) => {
    const active = tab === t.id;
    return (
      <button
        key={t.id}
        onClick={() => setTab(t.id)}
        aria-current={active ? "page" : undefined}
        className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13.5px] transition-colors ${focusRing} ${active ? navActive : navItem}`}
      >
        {t.icon}
        <span className="flex-1 text-left">{t.label}</span>
        {t.badge ? (
          <span className="a-mono min-w-[20px] h-5 px-1.5 rounded-full bg-[var(--color-accent)] text-[var(--a-on-accent)] text-[10.5px] font-medium flex items-center justify-center">{t.badge}</span>
        ) : null}
      </button>
    );
  };

  const current = NAV.find((t) => t.id === tab);

  return (
    <div className="a-root a-shell min-h-screen lg:flex">
      {/* Barre du téléphone : le menu passe dans un tiroir sous 1024 px. */}
      <header className="a-sidebar lg:hidden sticky top-0 z-30 h-14 px-3 flex items-center gap-2 border-b border-slate-200">
        <button
          onClick={() => setMenuOpen(true)}
          aria-label="Ouvrir le menu"
          aria-expanded={menuOpen}
          className={`w-10 h-10 rounded-lg flex items-center justify-center text-slate-600 hover:bg-slate-900/[0.04] ${focusRing}`}
        >
          <Menu size={20} strokeWidth={1.75} />
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/logo.svg" alt="" className="w-7 h-7" />
        <p className="text-[14px] font-bold text-slate-900 truncate">{current?.label}</p>
      </header>

      {menuOpen && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black/50" onClick={() => setMenuOpen(false)} aria-hidden="true" />
      )}

      {/* Sidebar : fixe sur ordinateur, tiroir sur téléphone. */}
      <aside
        className={`a-sidebar w-[248px] lg:w-[232px] flex-shrink-0 flex flex-col h-screen fixed lg:sticky top-0 left-0 z-50 transition-transform duration-200 ${menuOpen ? "translate-x-0" : "-translate-x-full"} lg:translate-x-0`}
      >
        <div className="px-5 h-[68px] flex items-center gap-3 flex-shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.svg" alt="Robi AI" className="w-8 h-8" />
          <div className="flex-1">
            <p className="text-[14px] font-bold tracking-[-0.01em] text-slate-900 leading-none">Robi AI</p>
            <p className="a-mono text-[10px] uppercase tracking-[0.14em] text-slate-400 mt-1">Admin</p>
          </div>
          <button
            onClick={() => setMenuOpen(false)}
            aria-label="Fermer le menu"
            className={`lg:hidden w-9 h-9 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-900/[0.04] ${focusRing}`}
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>

        <nav className="flex-1 px-3 pb-3 overflow-y-auto space-y-4">
          {NAV_GROUPS.map((g) => (
            <div key={g.label} className="space-y-0.5">
              <p className="a-mono px-3 pb-1 text-[10px] uppercase tracking-[0.14em] text-slate-400">{g.label}</p>
              {g.items.map(navButton)}
            </div>
          ))}
        </nav>

        <div className="p-3 border-t border-slate-200 space-y-0.5">
          <ModeToggle />
          <ThemePicker />
          {/* Link plutôt que <a> : un href brut rechargeait toute l'app
              (flash blanc + re-auth Firebase) pour revenir sur le site. */}
          <Link href="/" className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13.5px] transition-colors ${focusRing} ${navItem}`}>
            <ArrowUpRight {...ICON} />
            <span>Voir le site</span>
          </Link>
          <button onClick={() => signOut()} className={`w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13.5px] font-medium text-slate-500 hover:text-red-600 hover:bg-red-600/[0.06] transition-colors ${focusRing}`}>
            <LogOut {...ICON} />
            <span>Déconnexion</span>
          </button>
        </div>
      </aside>

      {/* Main */}
      <main className="flex-1 min-w-0 overflow-auto">
        {/* 1600px : au-delà, une ligne de tableau s'étire trop pour que l'œil
            garde sa ligne en la balayant. En dessous (l'ancien max-w-5xl, soit
            1024px), le kanban et la carte monde étouffaient. */}
        <div className="mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 sm:py-8 md:px-10">
          {/* Le filet bas ancre le titre : sur 1600px de large, un titre sans
              séparateur flotte au-dessus du contenu au lieu de le coiffer. */}
          <header key={`h-${tab}`} className="a-rise mb-8 pb-6 border-b border-slate-200">
            <h1 className="text-[24px] sm:text-[28px] font-bold leading-none tracking-[-0.03em] text-slate-900">{current?.label}</h1>
            <p className="text-[13.5px] mt-2.5 text-slate-500">{subtitle[tab]}</p>
          </header>
          {/* La clé rejoue l'entrée en cascade à chaque changement d'onglet. */}
          <div key={tab} className="a-tab-enter">
            {tab === "cockpit" && <CockpitTab onNavigate={setTab} />}
            {tab === "pilotage" && <PilotageTab visits={visits} />}
            {tab === "depenses" && <DepensesTab />}
            {tab === "kanban" && <KanbanTab />}
            {tab === "reseaux" && <ReseauxTab />}
            {tab === "ads" && <AdsTab />}
            {tab === "fichiers" && <FichiersTab />}
            {tab === "sante" && <SanteTab />}
            {tab === "produit" && <ProduitTab />}
            {tab === "acquisition" && (
              <div className="space-y-8">
                <AcquisitionTab />
                <LancementTab />
              </div>
            )}
            {tab === "influenceurs" && <InfluenceursTab />}
            {tab === "analytics" && <AnalyticsTab visits={visits} />}
            {tab === "seo" && <SeoTab keywords={seoKeywords} />}
            {tab === "blog" && <BlogTab articles={articles} />}
            {tab === "reglages" && <ReglagesTab />}
          </div>
        </div>
      </main>

      <Toaster />
    </div>
  );
}

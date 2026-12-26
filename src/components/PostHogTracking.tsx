"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import type { PostHog } from "posthog-js";
import { apresChargement } from "@/lib/apresChargement";
import { isInternalDevice } from "@/lib/internalTraffic";

const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY;
const POSTHOG_HOST =
  process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://eu.i.posthog.com";

/**
 * PostHog n'est téléchargé qu'une fois la page affichée. Ce qui arrive avant
 * (vue de page, clic) attend ici, avec son heure, et part dès qu'il est prêt.
 */
let posthog: PostHog | null = null;
const enAttente: { nom: string; infos: Record<string, unknown>; quand: Date }[] = [];
function capture(nom: string, infos: Record<string, unknown>) {
  if (posthog) posthog.capture(nom, infos);
  else enAttente.push({ nom, infos, quand: new Date() });
}

/**
 * PostHog pour le site public — l'autre moitié du tunnel, celle que l'app
 * (go.robi-app.com) ne peut pas voir : d'où viennent les visiteurs et
 * combien cliquent vers l'app.
 *
 * Le même projet PostHog que l'app, volontairement : deux projets séparés
 * couperaient le parcours en deux et rendraient tout taux de conversion
 * incalculable. La clé doit donc être la même valeur `phc_` des deux côtés.
 *
 * No-op si la clé est absente, comme VisitLogger avec Firebase.
 */
export function PostHogTracking() {
  const pathname = usePathname();

  useEffect(() => {
    if (!POSTHOG_KEY) {
      // Échouer bruyamment. La clé est figée dans le bundle au moment du
      // build : si elle manque alors, le site se tait pour toujours sans
      // qu'aucune erreur n'apparaisse nulle part — on l'a découvert en
      // constatant zéro page vue côté PostHog alors que tout semblait posé.
      console.warn(
        "[PostHog] NEXT_PUBLIC_POSTHOG_KEY absente du build : le site " +
          "n'envoie aucune mesure. Vérifier la variable sur le projet Vercel " +
          "du site, puis redéployer (la valeur est lue à la construction).",
      );
      return;
    }
    if (posthog) return;
    // Appareil de l'équipe (marqué en ouvrant l'admin) : on n'initialise pas,
    // rien ne part. Les deux effets suivants s'arrêtent sur la même condition.
    if (isInternalDevice()) return;

    const cle = POSTHOG_KEY;
    return apresChargement(() => {
      import("posthog-js").then(({ default: ph }) => {
        if (posthog) return;
        ph.init(cle, {
          api_host: POSTHOG_HOST,
          person_profiles: "identified_only",
          // Le routeur App fait de la navigation côté client : la capture
          // automatique ne verrait que le premier chargement. On envoie
          // `$pageview` à la main sur chaque changement de route (plus bas).
          capture_pageview: false,
          // LE point qui relie les deux dépôts. Le cookie est posé sur
          // `.robi-app.com` plutôt que sur l'hôte exact, donc un visiteur reste
          // la même personne entre robi-app.com et go.robi-app.com. Sans ça,
          // chaque inscrit compterait pour deux et l'attribution serait perdue
          // au moment précis où elle devient intéressante. C'est déjà le
          // comportement par défaut de posthog-js pour ce domaine ; explicite
          // ici parce que tout le montage en dépend.
          cross_subdomain_cookie: true,
        });
        posthog = ph;
        for (const { nom, infos, quand } of enAttente.splice(0)) ph.capture(nom, infos, { timestamp: quand });
      }).catch(() => { /* bloqueur de publicité ou réseau : pas de mesure, comme avant */ });
    });
  }, []);

  // Vue de page, y compris les navigations client. `$current_url` est lu sur
  // window plutôt que construit depuis `pathname` : il porte la query string,
  // donc les `utm_*` et le `?ref=` d'affiliation.
  useEffect(() => {
    if (!POSTHOG_KEY || !pathname || isInternalDevice()) return;
    capture("$pageview", { $current_url: window.location.href });
  }, [pathname]);

  // Clic vers l'app : la dernière chose observable ici, la première marche du
  // tunnel. Délégué sur le document comme le handler d'affiliation — les CTA
  // sont dispersés dans une quinzaine de composants, les intercepter un par un
  // serait à refaire à chaque nouvelle page.
  useEffect(() => {
    if (!POSTHOG_KEY || isInternalDevice()) return;

    const onClick = (e: MouseEvent) => {
      const link = (e.target as HTMLElement | null)?.closest?.("a");
      if (!link?.href?.includes("go.robi-app.com")) return;

      capture("cta_app_clicked", {
        texte: link.textContent?.trim().slice(0, 80) || undefined,
        page: window.location.pathname,
        destination: link.href,
      });
    };

    document.addEventListener("click", onClick, { passive: true });
    return () => document.removeEventListener("click", onClick);
  }, []);

  return null;
}

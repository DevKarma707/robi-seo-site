"use client";

import React from "react";
import { ClipboardCopy, Wrench } from "lucide-react";
import { claudeLink, type RepoKey } from "@/lib/launchTasks";
import { btn, btnAccent } from "./ui";
import { toast } from "./toast";

/** Ce qu'il faut à une session Claude Code pour corriger un problème sans autre contexte. */
export interface Probleme {
  /** Une phrase : ce qui ne va pas. */
  titre: string;
  /** Les preuves : messages d'erreur, nombre, dates, comptes touchés. */
  preuves?: string[];
  /** Où chercher en premier, si on le sait. */
  piste?: string;
  /** Le geste déjà suggéré par l'admin. */
  aFaire?: string;
  repo?: RepoKey;
}

/**
 * Le brief collé dans la session. Autonome : la session ne voit ni l'admin
 * ni cette page, tout doit tenir dans le texte.
 */
export function briefCorrection(p: Probleme): string {
  const repo = p.repo ?? "app";
  return [
    `Problème signalé par l'admin Robi (onglet Santé) : ${p.titre}`,
    p.preuves?.length ? `Ce qu'on observe :\n${p.preuves.map((x) => `- ${x}`).join("\n")}` : null,
    p.aFaire ? `Piste donnée par l'admin : ${p.aFaire}` : null,
    p.piste ? `Où regarder d'abord : ${p.piste}` : null,
    [
      "Projet Robi, deux dépôts :",
      "- ~/Desktop/ROBI/ROBI_APP — l'app et ses Cloud Functions (functions/src), repo DevKarma707/ROBI_AI",
      "- ~/Desktop/ROBI/ROBI_WEB — le site et l'admin, repo DevKarma707/robi-seo-site",
      `Session ouverte dans ${repo === "app" ? "ROBI_APP" : "ROBI_WEB"}. Le CLAUDE.md du dépôt porte les règles (région europe-west1, projet Firebase robi-ai-system, déploiement).`,
    ].join("\n"),
    "Ce que j'attends : trouve la cause dans le code et les journaux, corrige-la, vérifie, mets en ligne selon le CLAUDE.md, puis explique-moi en deux phrases simples ce qui se passait et ce que tu as changé. Je ne suis pas développeur.",
  ].filter((b): b is string => !!b).join("\n\n");
}

/**
 * « Corriger avec Claude Code » : ouvre une session sur le bon dépôt avec le
 * brief prêt (lien claude://code/new, comme le bouton Desktop du kanban). Ne
 * marche que sur le Mac où Claude Code est installé : ailleurs, « Copier le
 * brief » permet de le coller dans une session ouverte à la main.
 */
export default function FixWithClaude({ probleme, small = false }: { probleme: Probleme; small?: boolean }) {
  const brief = briefCorrection(probleme);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(brief);
      toast("ok", "Brief copié : colle-le dans Claude Code.");
    } catch {
      toast("err", "Copie impossible depuis ce navigateur.");
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <a
        href={claudeLink(brief, probleme.repo ?? "app")}
        className={`${small ? btn : btnAccent} whitespace-nowrap`}
        title="Ouvre l'app Claude sur ton Mac (onglet Code), avec le problème déjà expliqué"
      >
        <Wrench size={13} /> {small ? "Corriger avec Claude" : "Corriger avec Claude Code"}
      </a>
      {!small && (
        <button type="button" onClick={() => void copy()} className={btn} title="Si tu n'es pas sur ton Mac">
          <ClipboardCopy size={13} /> Copier le brief
        </button>
      )}
    </div>
  );
}

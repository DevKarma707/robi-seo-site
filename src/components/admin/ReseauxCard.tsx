"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { auth } from "@/lib/firebase";
import { RESEAUX_ROBI, LIBELLES } from "@/lib/postizReseaux";
import type { CompteReseau } from "@/lib/postiz";
import { btnGhost, btnPrimary, card } from "./ui";

const ONGLET_KEY = "robi-admin-onglet";

const appel = async (init?: RequestInit) => {
  const token = await auth?.currentUser?.getIdToken();
  if (!token) throw new Error("login");
  const res = await fetch("/api/admin/postiz", {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init?.body ? { "Content-Type": "application/json" } : {}) },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((json as { error?: string }).error || "erreur");
  return json;
};

const MESSAGES: Record<string, string> = {
  not_configured: "Postiz n'est pas branché sur le serveur.",
  postiz_down: "Postiz ne répond pas.",
};

/** Comptes de réseaux sociaux branchés dans Postiz pour Robi. */
export default function ReseauxCard() {
  const [comptes, setComptes] = useState<CompteReseau[] | null>(null);
  const [erreur, setErreur] = useState<string | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);

  const charger = useCallback(async () => {
    try {
      setComptes((await appel()) as CompteReseau[]);
      setErreur(null);
    } catch (e) {
      setComptes([]);
      setErreur(MESSAGES[(e as Error).message] || "Postiz ne répond pas.");
    }
  }, []);

  useEffect(() => {
    charger();
  }, [charger]);

  const brancher = async (reseau: string) => {
    setOccupe(reseau);
    setErreur(null);
    try {
      const { url } = (await appel({ method: "POST", body: JSON.stringify({ reseau }) })) as { url: string };
      // Au retour, l'admin rouvre les Réglages.
      try { localStorage.setItem(ONGLET_KEY, "reglages"); } catch {}
      window.location.assign(url);
    } catch (e) {
      setOccupe(null);
      setErreur(MESSAGES[(e as Error).message] || "Postiz ne répond pas.");
    }
  };

  return (
    <section className={`${card} p-5`}>
      <h2 className="text-[15px] font-bold text-slate-900 mb-4">Réseaux</h2>

      {comptes && comptes.length > 0 && (
        <ul className="divide-y divide-slate-200 mb-4">
          {comptes.map((c) => (
            <li key={c.id} className="flex items-center gap-3 py-3 flex-wrap">
              {c.picture ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={c.picture} alt="" className="w-9 h-9 rounded-full object-cover bg-slate-200" referrerPolicy="no-referrer" />
              ) : (
                <span className="w-9 h-9 rounded-full bg-slate-200" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold text-slate-900 truncate">{c.name}</p>
                <p className="text-[12px] text-slate-500">{LIBELLES[c.identifier] || c.identifier}</p>
              </div>
              {c.aReconnecter ? (
                <>
                  <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-600">À reconnecter</span>
                  <button className={btnGhost} disabled={occupe !== null} onClick={() => brancher(c.identifier)}>Reconnecter</button>
                </>
              ) : (
                <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600">Connecté</span>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-wrap gap-2">
        {RESEAUX_ROBI.map((r) => (
          <button key={r.id} className={`${btnPrimary} flex items-center gap-1`} disabled={occupe !== null} onClick={() => brancher(r.id)}>
            <Plus size={12} /> {r.label}
          </button>
        ))}
      </div>

      {erreur && <p role="alert" className="text-[12.5px] text-red-500 mt-3">{erreur}</p>}
    </section>
  );
}

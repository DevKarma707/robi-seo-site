"use client";

import React, { useCallback, useEffect, useState } from "react";
import { RefreshCw, AlertTriangle } from "lucide-react";
import { fetchLaunchConfig, saveLaunchConfig, type LaunchConfig } from "@/lib/adminApi";
import { btn, card } from "./ui";

// L'offre Lifetime est arrêtée depuis novembre 2026 : cet onglet ne pilote plus
// que les relances e-mail, dont l'interrupteur vit dans la même config serveur.
const LancementTab: React.FC = () => {
  const [config, setConfig] = useState<LaunchConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setConfig(await fetchLaunchConfig());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (patch: Partial<LaunchConfig>) => {
    setSaving(true);
    setError(null);
    try {
      setConfig(await saveLaunchConfig(patch));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  if (loading && !config) {
    return (
      <div className="flex items-center gap-2 text-slate-400 text-sm py-10">
        <RefreshCw size={16} className="animate-spin" /> Chargement…
      </div>
    );
  }

  if (error && !config) {
    return (
      <div className={`${card} p-5 space-y-2`}>
        <div className="flex items-center gap-2 text-red-600">
          <AlertTriangle size={16} />
          <p className="font-black text-sm">Configuration indisponible</p>
        </div>
        <p className="text-xs text-slate-600">{error}</p>
        <button onClick={load} className={`${btn} mt-2`}>
          Réessayer
        </button>
      </div>
    );
  }

  if (!config) return null;

  return (
    <div className="space-y-6">
      {/* Relances e-mail des inscrits */}
      <div className={`${card} p-5 space-y-3`}>
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-black uppercase tracking-widest text-slate-900">Relances e-mail des inscrits (J+1, J+2)</p>
            <p className="text-[11px] text-slate-500 leading-relaxed max-w-[70ch]">
              Chaque matin à 10 h, signés « Robi AI », aux comptes gratuits à l&apos;adresse confirmée :
              <b> J+1</b> premier devis dicté, <b>J+2</b> relances automatiques + Factur-X.
              Désinscription en un clic dans chaque mail.
              Concerne les comptes créés à partir de 2 jours avant l&apos;activation, jamais l&apos;ancien fichier.
            </p>
            {config.nurture?.since && (
              <p className="text-[10px] text-slate-400">
                Activées le {new Date(config.nurture.since).toLocaleString("fr-FR")}.
              </p>
            )}
          </div>
          <button
            onClick={() => save({ nurture: { enabled: !config.nurture?.enabled, since: config.nurture?.since ?? null } })}
            disabled={saving}
            className={`px-3 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all disabled:opacity-40 flex-none ${
              config.nurture?.enabled ? "bg-[var(--color-accent)] text-[var(--color-text-on-accent)]" : "bg-slate-100 text-slate-600"
            }`}
          >
            {config.nurture?.enabled ? "Actives" : "Désactivées"}
          </button>
        </div>
      </div>
      {error && <p className="text-[11px] text-red-600">{error}</p>}
    </div>
  );
};

export default LancementTab;

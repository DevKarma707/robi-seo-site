/**
 * Lance `tache` une fois la page affichée et le navigateur au repos.
 *
 * Mesures d'audience, compteur de visites, fond animé : rien de tout ça ne
 * doit passer avant le titre et le bouton. Renvoie de quoi annuler.
 */
export function apresChargement(tache: () => void): () => void {
  let repos: number | undefined;
  let minuteur: ReturnType<typeof setTimeout> | undefined;
  const auRepos = () => {
    // Safari ne connaît pas requestIdleCallback.
    if (typeof window.requestIdleCallback === "function") repos = window.requestIdleCallback(tache, { timeout: 1500 });
    else minuteur = setTimeout(tache, 200);
  };
  if (document.readyState === "complete") auRepos();
  else window.addEventListener("load", auRepos, { once: true });
  return () => {
    window.removeEventListener("load", auRepos);
    if (repos !== undefined) window.cancelIdleCallback(repos);
    clearTimeout(minuteur);
  };
}

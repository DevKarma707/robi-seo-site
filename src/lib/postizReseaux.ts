// Config de la carte « Réseaux » (Réglages) : seul fichier à modifier pour changer les réseaux ou le filtre.

/** Réseaux proposés dans « + … » (identifiant Postiz → libellé court). Une seule constante à modifier. */
export const RESEAUX_ROBI = [
  { id: "tiktok", label: "TikTok" },
  { id: "facebook", label: "Facebook" },
  { id: "instagram", label: "Instagram" },
  { id: "linkedin-page", label: "LinkedIn" },
  { id: "youtube", label: "YouTube" },
] as const;

/** Un compte Postiz est à Robi si son nom ou son profil contient ce mot (minuscules). */
export const MOT_ROBI = "robi";

export const LIBELLES: Record<string, string> = {
  tiktok: "TikTok",
  facebook: "Facebook",
  instagram: "Instagram",
  "linkedin-page": "LinkedIn",
  linkedin: "LinkedIn",
  youtube: "YouTube",
};

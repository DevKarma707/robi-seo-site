// Postiz (planificateur de réseaux sociaux, auto-hébergé) : côté serveur uniquement.
// La clé API ne sort jamais d'ici : le navigateur ne parle qu'à /api/admin/postiz.

const POSTIZ_BASE =
  process.env.POSTIZ_API_URL || "https://postiz.193-203-191-30.sslip.io/api/public/v1";

import { MOT_ROBI } from "./postizReseaux";

export interface CompteReseau {
  id: string;
  name: string;
  identifier: string;
  picture: string | null;
  profile: string | null;
  aReconnecter: boolean;
}

interface BruteIntegration {
  id?: string;
  name?: string;
  identifier?: string;
  picture?: string | null;
  profile?: string | null;
  disabled?: boolean;
  reconnectSuggested?: boolean;
}

export class PostizError extends Error {
  constructor(public code: "not_configured" | "postiz_down") {
    super(code);
  }
}

const appeler = async (chemin: string, init?: RequestInit) => {
  const key = process.env.POSTIZ_API_KEY?.trim();
  if (!key) throw new PostizError("not_configured");
  let res: Response;
  try {
    res = await fetch(`${POSTIZ_BASE}${chemin}`, {
      ...init,
      headers: { Authorization: key, "Content-Type": "application/json", ...(init?.headers || {}) },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new PostizError("postiz_down");
  }
  if (!res.ok) throw new PostizError("postiz_down");
  return res.json();
};

export const listerComptesRobi = async (): Promise<CompteReseau[]> => {
  const brut = (await appeler("/integrations")) as BruteIntegration[];
  if (!Array.isArray(brut)) throw new PostizError("postiz_down");
  return brut
    .filter((i) => i.id && i.identifier)
    .filter((i) => `${i.name ?? ""} ${i.profile ?? ""}`.toLowerCase().includes(MOT_ROBI))
    .map((i) => ({
      id: i.id as string,
      name: i.name || i.profile || (i.identifier as string),
      identifier: i.identifier as string,
      picture: i.picture ?? null,
      profile: i.profile ?? null,
      aReconnecter: !!(i.disabled || i.reconnectSuggested),
    }));
};

export const lienDeConnexion = async (reseau: string, redirectUrl: string): Promise<string> => {
  const json = (await appeler("/integrations/connect", {
    method: "POST",
    body: JSON.stringify({ integration: reseau, redirectUrl }),
  })) as { url?: string };
  if (!json?.url) throw new PostizError("postiz_down");
  return json.url;
};

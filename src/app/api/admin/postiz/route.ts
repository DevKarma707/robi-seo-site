import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/adminAuth";
import { RESEAUX_ROBI } from "@/lib/postizReseaux";
import { listerComptesRobi, lienDeConnexion, PostizError } from "@/lib/postiz";

export const dynamic = "force-dynamic";

const refuser = (e: unknown) => {
  const code = e instanceof PostizError ? e.code : "postiz_down";
  return NextResponse.json({ error: code }, { status: code === "not_configured" ? 500 : 502 });
};

/** Page Réglages de l'admin : on y revient après l'autorisation chez le réseau. */
const retour = (req: Request) => {
  const hote = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").toLowerCase();
  const sur = /(^|\.)robi-app\.com$/.test(hote) || hote.endsWith(".vercel.app") ? hote : "robi-app.com";
  return `https://${sur}/admin`;
};

/** Comptes branchés dans Postiz pour Robi. */
export async function GET(req: Request) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });
  try {
    return NextResponse.json(await listerComptesRobi());
  } catch (e) {
    return refuser(e);
  }
}

/** Crée le lien pour brancher (ou rebrancher) un réseau : { reseau }. */
export async function POST(req: Request) {
  const guard = await requireAdmin(req);
  if (!guard.ok) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const body = (await req.json().catch(() => ({}))) as { reseau?: string };
  const reseau = RESEAUX_ROBI.find((r) => r.id === body.reseau);
  if (!reseau) return NextResponse.json({ error: "reseau_inconnu" }, { status: 400 });
  try {
    return NextResponse.json({ url: await lienDeConnexion(reseau.id, retour(req)) });
  } catch (e) {
    return refuser(e);
  }
}

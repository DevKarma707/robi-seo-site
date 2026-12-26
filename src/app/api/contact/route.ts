import { NextResponse } from "next/server";
import { adminEmail, renderPartnerMail, sendPartnerMail } from "@/lib/partenaires";

export const dynamic = "force-dynamic";

/**
 * Formulaire de contact du site : le message part par mail à l'équipe, et
 * « Répondre » écrit directement au visiteur.
 *
 * Aucune confirmation n'est envoyée à l'adresse saisie : n'importe qui pourrait
 * s'en servir pour faire écrire Robi à un inconnu. Et si le mail ne part pas,
 * on renvoie une erreur : annoncer « envoyé » à tort perd le message.
 */

const SUBJECTS: Record<string, string> = {
  general: "Question générale",
  sales: "Ventes",
  support: "Support",
  partnership: "Partenariat",
};

const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Anti-abus minimal : 5 messages par IP et par heure. */
const hits = new Map<string, { n: number; at: number }>();
const rateLimited = (ip: string) => {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.at > 3600_000) { hits.set(ip, { n: 1, at: now }); return false; }
  h.n += 1;
  return h.n > 5;
};

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "?";
  if (rateLimited(ip)) return NextResponse.json({ error: "trop_de_tentatives" }, { status: 429 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return NextResponse.json({ error: "requete" }, { status: 400 });

  // Champ piège invisible : un robot le remplit, un humain non.
  if (clean(body.website, 10)) return NextResponse.json({ success: true });

  const name = clean(body.name, 80).replace(/\s+/g, " ");
  const email = clean(body.email, 120);
  const subject = SUBJECTS[clean(body.subject, 20)] ?? SUBJECTS.general;
  const message = clean(body.message, 5000);

  if (!name) return NextResponse.json({ error: "nom" }, { status: 400 });
  if (!EMAIL.test(email)) return NextResponse.json({ error: "email" }, { status: 400 });
  if (message.length < 10) return NextResponse.json({ error: "message" }, { status: 400 });

  const to = adminEmail();
  const { html, text } = renderPartnerMail({
    kicker: "Robi AI · Contact",
    title: `${subject} : ${name}`,
    blocks: message.split(/\n+/).map((line) => ({ kind: "p" as const, text: line })),
    footer: `Envoyé depuis le formulaire de contact par ${name} (${email}). Répondre à ce mail lui écrit directement.`,
  });
  const sent = !!to && (await sendPartnerMail({ to, replyTo: email, subject: `[Robi] ${subject} : ${name}`, html, text }));

  if (!sent) {
    console.error("[contact] message non transmis");
    return NextResponse.json({ error: "envoi" }, { status: 502 });
  }
  return NextResponse.json({ success: true });
}

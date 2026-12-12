# Product Hunt — kit de lancement Robi AI

Préparé le 12/12/2026. Rien n'est soumis : c'est un dossier prêt à coller sur Product Hunt le jour où Ralph choisit la date. Rien n'est inventé — les prix, fonctionnalités et dates viennent du code en prod (`src/components/sections/Pricing.tsx`, `src/lib/i18n/config.ts`, `src/lib/i18n/locales/en.json`).

## Pourquoi maintenant

L'offre de lancement (89 €/an ramené à **59 €** la 1re année) s'arrête le **31/12/2026**. Lancer sur Product Hunt avant cette date donne une vraie urgence à afficher ("ends Dec 31") — après, il faudra une autre accroche, le prix normal n'a rien d'exceptionnel pour un public PH.

À vérifier avant de poser la date : les captures d'écran et fiches store (tâche A4JZeJAl9Sik3U50iKJb, pas encore faite) — Product Hunt veut de vraies images produit, pas de maquette. Pas de date de lancement sans elles.

## Ce qu'on peut dire (public anglophone, PH)

- Robi AI writes invoices and quotes from speech ("invoice Martin, floor install, 30 sq m" → document ready).
- Unlimited invoices and quotes, e-signature, online payment, automatic payment reminders.
- Factur-X compliant electronic invoicing — **France only** (ne pas généraliser à l'international).
- Paid from day one, no free tier (retiré le 09/12/2026) — monthly, yearly or 2-year plan, no commitment on monthly.
- Launch price: **$59 for year one** (pricing shown in EUR on the site; convert per visitor's currency, ne jamais afficher "$49" ou un autre chiffre).

## Ce qu'on ne dit pas

- Pas de "free forever" ni de "free trial" : il n'y a plus d'offre gratuite.
- Pas de "lifetime deal" : l'offre à vie est arrêtée depuis novembre 2026.
- Pas de "no subscription" : Robi AI est un abonnement.
- Pas de chiffre de clients, de note moyenne ou de témoignage inventés — Product Hunt sanctionne vite les faux avis.
- Pas de "Factur-X compliant" présenté comme un avantage mondial : c'est une obligation française (EN 16931, échéance du 1er septembre 2026 pour la réception).
- La mascotte n'est jamais redessinée pour l'occasion : utiliser `public/robot-mark.svg` ou `public/logo.svg` tels quels.

## Tagline (≤ 60 caractères, exigé par PH)

1. **"Say it, get your invoice."** (26) — reprend le meta title EN existant, le plus direct.
2. **"Invoices and quotes, written by your voice."** (45)
3. **"Talk. Robi writes the invoice."** (31)

Recommandation : option 1, déjà le positionnement du site (`meta.title` de `en.json`), cohérence entre la fiche PH et la landing.

## Description de la fiche (sous la tagline, ~200 caractères)

> Describe the job out loud — Robi AI drafts the quote or invoice in under 30 seconds, sends it, and chases late payers for you. Unlimited invoices, e-signature, one-click payment. Paid plans from $14/mo, $59 for year one until Dec 31.

## Catégories / topics PH à cocher

`Invoicing`, `Productivity`, `Artificial Intelligence`, `SaaS`, `Freelance` — les 5 les plus proches du produit, pas plus (PH limite et un topic hors sujet dilue l'audience).

## Premier commentaire du maker (à poster à la seconde même du lancement)

> Hey Product Hunt 👋
>
> I'm one of the people behind Robi AI. We built it because invoicing is the task every freelancer and small business owner puts off — not because it's hard, but because it's tedious: open a template, fill in the same fields, remember to follow up when the client doesn't pay.
>
> Robi AI skips the form. You describe the job out loud or type it — "invoice Martin, floor installation, 30 sq m" — and it drafts the document in under 30 seconds. You review, send, and it automatically chases the client if they're late.
>
> A few things we're proud of:
> - E-signature on quotes, so a client can sign on your phone before you leave the job site.
> - One-click online payment on invoices.
> - Factur-X electronic invoicing built in for French businesses, ahead of the EU mandate.
>
> It's a paid product from day one — no free tier, because we'd rather build for people who actually need this than optimize a free trial funnel. Launch pricing is $59 for the first year (regularly $89/year) until December 31.
>
> We'd love your feedback, especially from anyone who's tried to make invoicing less annoying before — what did you try, what didn't stick?

Note : commentaire en anglais (public PH), ton direct, pas de superlatif ("revolutionary", "game-changing") ni de formule IA ("In today's fast-paced world..."). Pas de métaphore filée, pas de triplet forcé.

## Visuels requis (à préparer avec la tâche captures/fiches store)

- 1 image de couverture (1270×760 ou ratio PH recommandé) montrant l'écran de création d'une facture par la voix.
- 3 à 5 captures : dictée vocale → document généré, signature électronique sur un devis, écran de relance automatique, tableau de bord factures/devis.
- Pas de vidéo obligatoire, mais un GIF de 10-15s (dictée → PDF envoyé) aide beaucoup sur PH.
- Logo carré sur fond uni (Amethyst `#0D0630` ou blanc) avec le robot Lime — `public/robot-mark.svg`, jamais redessiné.

## Qui prévenir le jour J (cadre, pas de noms inventés)

Product Hunt se joue dans les 24 premières heures : les premiers votes et commentaires viennent de gens qui connaissent déjà le produit, pas d'inconnus. À constituer par Ralph (données qu'un agent VPS n'a pas et ne doit pas inventer) :

- Utilisateurs actuels de Robi AI qui ont donné un retour positif (support, Telegram, réseaux).
- Contacts personnels et professionnels de Ralph déjà convaincus par la démo.
- Partenaires du kit influenceurs (`content/partenaires/kit-partenaires.md`, une fois signé) : prévenir le jour du lancement, pas avant.
- Communautés où Ralph est déjà actif (pas de spam dans des groupes où il n'a jamais posté) : indie hackers, freelances, communautés SaaS françaises.

Message type à adapter, pas à copier tel quel (PH repère et pénalise les messages identiques envoyés en masse) :

> We're live on Product Hunt today with Robi AI — the invoicing app that writes your invoices from your voice. Would mean a lot if you checked it out and left a comment, even a quick one: [lien PH]

## Checklist jour J

1. Lancer à 00:01 PST (minuit côte Ouest américaine) — c'est l'heure de référence PH, un lancement plus tard dans la journée américaine perd des heures de visibilité.
2. Poster le commentaire maker dans les 5 minutes.
3. Répondre à chaque commentaire dans l'heure, toute la journée — PH valorise l'engagement du maker autant que les votes.
4. Pas de vote pour soi-même ni de demande explicite de "upvote" (contraire aux règles PH, risque de retrait de la fiche).
5. Suivre les mentions et répondre aux questions sur les réseaux Robi AI en parallèle (voir `src/components/admin` onglet Réseaux pour programmer les relais FR/EN).

## FAQ anticipée (réponses honnêtes, pas de promesse non tenue)

**Is there a free plan?** No — Robi AI is paid from day one. We'd rather build for people who need it than run a free-tier funnel.

**Does it work outside France?** The voice-to-invoice flow works anywhere; Factur-X electronic invoicing is France-specific, tied to the French EN 16931 mandate.

**What languages does it support?** French, English, Spanish for the app and site.

**How is this different from [Invoice Fly / Bonsai / etc.]?** Comparer uniquement sur des faits vérifiables (voir les comparatifs déjà publiés sur `/comparisons`), jamais inventer une fonctionnalité absente chez un concurrent.

**Is my data secure?** Hosted in Europe, GDPR-compliant, AES-256 encryption via Stripe for payments (cf. `trust` section de `en.json` — ne pas aller au-delà de ce qui est déjà affirmé sur le site).

---
Reste à faire avant la date : captures/fiches store (tâche séparée), choix de la date par Ralph, liste réelle des soutiens à prévenir.

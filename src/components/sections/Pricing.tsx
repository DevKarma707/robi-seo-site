"use client";

import { Check } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ScrollReveal } from "@/components/ui/ScrollReveal";
import { Locale, localeCurrencies, priceMap } from "@/lib/i18n/config";

const LAUNCH_END = Date.parse("2026-12-31T23:00:00Z"); // 01/01/2027 00:00 à Paris
const LAUNCH_PRICE = 59;

interface PricingProps {
  title?: string;
  subtitle?: string;
  dict?: any;
  locale?: Locale;
  fadeBottom?: boolean;
}

export function Pricing({
  title,
  subtitle,
  dict,
  locale = "fr",
}: PricingProps) {
  const p = dict?.pricing || {};
  const prices = priceMap[locale] || priceMap["fr"];
  const currencyInfo = localeCurrencies[locale] || localeCurrencies["fr"];

  // Helper function to format price using Intl API
  const formatPrice = (amount: number) => {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currencyInfo.currency,
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: currencyInfo.currency,
      maximumFractionDigits: 2,
    }).format(amount);
  };

  const features = [
    p.features?.unlimitedInvoices || "Factures et devis illimités",
    p.features?.autoReminders || "Relances et notifications automatiques",
    p.features?.voiceCreation || "Création par la voix grâce à l'IA",
    p.features?.designCustomization || "Personnalisation design avancée",
    p.features?.oneClickPayment || "Paiement en un clic",
    p.features?.eSignature,
    p.features?.openTracking,
    // Factur-X : France uniquement (la clé n'existe que dans fr.json).
    locale === "fr" ? p.features?.facturX : undefined,
    p.features?.humanSupport,
  ].filter(Boolean);

  const yearlyPerMonth = formatCurrency(prices.yearly / 12);
  // Offre de lancement : annuel à 59 € la 1re année pour toute souscription
  // jusqu'au 31/12/2026 (remise appliquée par le checkout Polar de l'app).
  // Euros seulement : la remise Polar est en EUR.
  const launch = currencyInfo.currency === "EUR" && Date.now() < LAUNCH_END;
  const biYearlyPerMonth = formatCurrency(prices.biYearly / 24);
  const biYearlySavings = formatPrice(Math.round(prices.monthly * 24 - prices.biYearly));

  const plans: Array<Record<string, any>> = [
    {
      key: "monthly",
      label: p.monthly || "Mensuel",
      price: formatPrice(prices.monthly),
      unit: p.month || "/mois",
      sub: p.noCommitment || "Sans engagement",
      extra: null as string | null,
      badge: null as string | null,
      cta: p.ctaMonthly || "CHOISIR MENSUEL",
      featured: false,
    },
    {
      key: "yearly",
      label: p.yearly || "Annuel",
      price: launch ? formatPrice(LAUNCH_PRICE) : formatPrice(prices.yearly),
      oldPrice: launch ? formatPrice(prices.yearly) : null,
      unit: launch ? "" : p.year || "/an",
      sub: launch
        ? (p.launchSub || "la 1re année, puis {price}/an").replace("{price}", formatPrice(prices.yearly))
        : `${yearlyPerMonth}${p.month || "/mois"}`,
      extra: launch ? p.launchExtra || "JUSQU'AU 31 DÉCEMBRE" : p.monthsSaved || "= 2 MOIS OFFERTS",
      badge: launch ? p.launchBadge || "OFFRE DE LANCEMENT" : p.mostPopular || "LE PLUS POPULAIRE",
      cta: p.ctaYearly || "CHOISIR ANNUEL",
      featured: true,
    },
    {
      key: "biYearly",
      label: p.biYearly || "Bi-annuel",
      price: formatPrice(prices.biYearly),
      unit: "",
      sub: `${biYearlyPerMonth}${p.month || "/mois"}`,
      extra: `${(p.savingsBiYearly || "Économisez").replace(/[0-9€$R.,]/g, "").trim()} ${biYearlySavings}`,
      badge: p.bestOffer || "MEILLEURE OFFRE",
      cta: p.ctaBiYearly || "CHOISIR BI-ANNUEL",
      featured: false,
    },
  ];

  return (
    <section id="pricing" className="py-24 bg-[#0D0630] relative overflow-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-40 -translate-x-1/2 w-[900px] max-w-full h-[520px] bg-[radial-gradient(closest-side,rgba(190,242,33,.07),transparent)]" />
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <ScrollReveal className="text-center mb-14">
          <h2 className="text-3xl md:text-5xl font-black text-white mb-5 tracking-tight">
            {title || "Des prix simples, sans frais cachés"}
          </h2>
          <p className="text-lg md:text-xl text-white/60 max-w-2xl mx-auto">
            {subtitle || "Choisissez le plan qui correspond à votre croissance."}
          </p>
        </ScrollReveal>

        {/* Abonnements — cartes compactes : les fonctionnalités sont les
            mêmes partout, elles sont listées une seule fois en dessous. */}
        <div className="home-snap -mx-4 flex gap-4 overflow-x-auto px-4 pb-2 pt-3 md:mx-0 md:grid md:grid-cols-3 md:gap-5 md:overflow-visible md:px-0 md:pb-0">
          {plans.map((plan) => (
            <ScrollReveal key={plan.key} className="w-[82%] shrink-0 md:w-auto">
              <div className={`relative h-full flex flex-col rounded-2xl p-6 ${plan.featured ? "border-2 border-[#BEF221] bg-[#BEF221]/[.06]" : "border border-white/10 bg-white/[.04]"}`}>
                {plan.badge && (
                  <span className={`absolute -top-3 left-6 px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider whitespace-nowrap ${plan.featured ? "bg-[#BEF221] text-[#0D0630]" : "bg-[#1a1040] border border-white/20 text-white"}`}>
                    {plan.badge}
                  </span>
                )}
                <p className={`text-xs font-bold uppercase tracking-widest mt-1 ${plan.featured ? "text-[#BEF221]" : "text-white/50"}`}>
                  {plan.label}
                </p>
                <div className="flex items-baseline gap-1 mt-3">
                  {"oldPrice" in plan && plan.oldPrice && (
                    <span className="text-xl font-bold text-white/40 line-through mr-1">{plan.oldPrice}</span>
                  )}
                  <span className="text-4xl md:text-[44px] font-black text-white tracking-tight leading-none">{plan.price}</span>
                  {plan.unit && <span className="text-white/50 text-sm">{plan.unit}</span>}
                </div>
                <p className="text-white/55 text-sm mt-2">{plan.sub}</p>
                <div className="min-h-[28px] mt-2 mb-6">
                  {plan.extra && (
                    <span className={`inline-block px-2.5 py-1 rounded-full text-[11px] font-black ${plan.featured ? "bg-[#BEF221] text-[#0D0630]" : "bg-[#BEF221]/10 text-[#BEF221]"}`}>
                      {plan.extra}
                    </span>
                  )}
                </div>
                <Button
                  href="https://go.robi-app.com/?signup"
                  variant={plan.featured ? "primary" : "outline"}
                  className={`mt-auto w-full font-black tracking-wider !text-sm ${plan.featured ? "" : "!border-white/30 !text-white hover:!bg-white hover:!text-[#0D0630]"}`}
                >
                  {plan.cta}
                </Button>
              </div>
            </ScrollReveal>
          ))}
        </div>

        <ScrollReveal className="mt-5">
          <div className="rounded-2xl border border-white/10 bg-white/[.03] px-6 py-5 flex flex-col md:flex-row md:items-center gap-4 md:gap-8">
            <p className="text-white text-lg font-extrabold tracking-tight leading-snug md:max-w-[11rem] shrink-0">
              {p.includedTitle || "Inclus dans toutes les formules"}
            </p>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2.5 flex-1">
              {features.map((f, i) => (
                <li key={i} className="flex items-center gap-2.5 text-sm text-white/75">
                  <span className="w-5 h-5 rounded-full flex items-center justify-center bg-[#BEF221] shrink-0">
                    <Check className="w-3 h-3 text-[#0D0630]" strokeWidth={3} />
                  </span>
                  {f}
                </li>
              ))}
            </ul>
          </div>
        </ScrollReveal>
      </div>
    </section>
  );
}

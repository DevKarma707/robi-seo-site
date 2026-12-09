import { MetadataRoute } from "next";
import {
  industries,
  comparisons,
  features,
  blogPosts,
  tools,
} from "@/data/seo-config";
import { locales, indexableContentLocales } from "@/lib/i18n/config";
import { getPublishedArticles } from "@/lib/blog-articles";
import { localePath } from "@/lib/seo/localizedPaths";

// Revalidate so articles published from /admin appear in the sitemap.
export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = "https://robi-app.com";

  // Helper: generate URLs for a given set of locales
  function urlsFor(
    localeSet: readonly string[],
    path: string,
    changeFrequency: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never",
    priority: number
  ) {
    return localeSet.map((locale) => ({
      url: `${baseUrl}${localePath(locale, path)}`,
      lastModified: new Date(),
      changeFrequency,
      priority,
      alternates: {
        languages: {
          ...Object.fromEntries(localeSet.map((l) => [l, `${baseUrl}${localePath(l, path)}`])),
          "x-default": `${baseUrl}${localePath("fr", path)}`,
        },
      },
    }));
  }
  // Toutes les locales : seulement les pages qui changent vraiment selon le
  // marché (accueil, tarifs en devise locale). Le reste n'existe qu'en
  // FR/EN/ES ; les variantes régionales sont en noindex (voir lib/seo/pageSeo)
  // et n'ont rien à faire dans le plan du site. Le 29/09/2026 il listait 806
  // URLs dont ~530 variantes : Google en laissait 468 « détectées, non indexées ».
  const localizedUrls = (
    path: string,
    cf: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never",
    p: number
  ) => urlsFor(locales, path, cf, p);
  // Only FR/EN/ES for thin templated pages (industries/features/comparisons)
  const coreUrls = (
    path: string,
    cf: "always" | "hourly" | "daily" | "weekly" | "monthly" | "yearly" | "never",
    p: number
  ) => urlsFor(indexableContentLocales, path, cf, p);

  // Static pages
  const staticPages = [
    ...localizedUrls("", "weekly", 1),
    // Page pilier "facture AI" — éditoriale FR/EN/ES uniquement
    ...coreUrls("/facture-ai", "weekly", 0.95),
    ...localizedUrls("/pricing", "weekly", 0.9),
    ...coreUrls("/features", "weekly", 0.9),
    ...coreUrls("/industries", "weekly", 0.8),
    ...coreUrls("/blog", "daily", 0.8),
    ...coreUrls("/tools", "monthly", 0.7),
    ...coreUrls("/contact", "monthly", 0.6),
    // Connexion : porte les requêtes de marque « robi ai login » (l'app reste en noindex).
    // Sans l'anglais : /en/login attirait les clients de l'opérateur Robi
    // (Bangladesh) qui cherchent « my robi login » — page en noindex.
    ...urlsFor(["fr", "es"], "/connexion", "monthly", 0.6),
    ...coreUrls("/partenaires", "monthly", 0.7),
    ...coreUrls("/legal", "yearly", 0.3),
    ...coreUrls("/privacy", "yearly", 0.3),
    ...coreUrls("/terms", "yearly", 0.3),
    ...coreUrls("/cgv", "yearly", 0.3),
  ];

  // Industry pages
  const industryPages = industries.flatMap((industry) =>
    coreUrls(`/industries/${industry.slug}`, "weekly", 0.8)
  );

  // Comparison pages (FR/EN/ES only)
  const comparisonPages = comparisons.flatMap((comparison) =>
    coreUrls(`/comparisons/${comparison.slug}`, "monthly", 0.7)
  );

  // Feature pages (FR/EN/ES only)
  const featurePages = features.flatMap((feature) =>
    coreUrls(`/features/${feature.slug}`, "monthly", 0.8)
  );

  // Blog posts (static, from seo-config)
  const blogPages = blogPosts.flatMap((post) =>
    coreUrls(`/blog/${post.slug}`, "monthly", 0.6)
  );

  // Blog posts published from /admin (Firestore), excluding any static dup
  const dbArticles = await getPublishedArticles();
  const staticSlugs = new Set(blogPosts.map((p) => p.slug));
  const dbBlogPages = dbArticles
    .filter((a) => !staticSlugs.has(a.slug))
    .flatMap((a) => coreUrls(`/blog/${a.slug}`, "weekly", 0.7));

  // Tools pages
  const toolPages = tools.flatMap((tool) =>
    coreUrls(`/tools/${tool.slug}`, "monthly", 0.7)
  );

  // Outils propres à la France : une seule URL, sans variantes (pageSeo "fr-only").
  const frOnlyPages = [
    {
      url: `${baseUrl}/fr/tools/modele-devis-auto-entrepreneur`,
      lastModified: new Date(),
      changeFrequency: "monthly" as const,
      priority: 0.8,
    },
  ];

  return [
    ...staticPages,
    ...frOnlyPages,
    ...industryPages,
    ...comparisonPages,
    ...featurePages,
    ...blogPages,
    ...dbBlogPages,
    ...toolPages,
  ];
}

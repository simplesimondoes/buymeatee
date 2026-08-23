import type { MetadataRoute } from "next";

import { locales } from "@/i18n/locales";
import { audiences } from "@/lib/content/audiences";
import { articles } from "@/lib/content/blog";
import { listPublicCreators, listPublicGoals } from "@/lib/discover/queries";
import { canonicalUrl, hreflangAlternates } from "@/lib/seo/metadata";

/**
 * Indexable public routes only (locale-free paths). Dashboards, settings,
 * admin, sign-in and gift confirmations are deliberately absent. Creator pages
 * ARE included now they are indexable (ADR-026) — see creatorEntries below.
 * The legal pages (privacy, terms, Impressum,
 * accessibility) are also absent: they are noindex so the operator's name and
 * address stay out of search results, so advertising them here would be
 * contradictory.
 */
/**
 * Creator entries come from the database, so the sitemap must not be frozen at
 * build time — a newly published creator page would never be advertised.
 * Revalidated hourly, matching the cadence of /discover's cross-creator reads.
 */
export const revalidate = 3600;

export const staticRoutes = [
  "/",
  "/discover",
  "/how-it-works",
  "/for-creators",
  "/for-supporters",
  "/about",
  "/faq",
  "/blog",
] as const;

/**
 * One sitemap entry per route × locale; each entry carries the full
 * hreflang alternates map (Google requires alternates to cross-reference
 * from every language version).
 */
/**
 * Creator pages with enough substance to be indexed, mirroring the gate in
 * app/[locale]/t/[username]/page.tsx. Deliberately conservative: a sitemap must
 * never advertise a noindex URL, so a creator who qualifies only through their
 * long-form `about` (not selected by these queries) is omitted rather than
 * risked. Reads go through the RLS-backed anon client, so deactivated creators
 * drop out automatically, and any failure yields no entries — a sitemap missing
 * creator pages is a much smaller problem than a sitemap that fails to build.
 */
async function creatorEntries(): Promise<MetadataRoute.Sitemap> {
  try {
    const [creators, goals] = await Promise.all([
      listPublicCreators(),
      listPublicGoals(),
    ]);
    const withActiveGoal = new Set(
      goals.filter((goal) => goal.status === "active").map((goal) => goal.creator_id),
    );
    return creators
      .filter(
        (creator) =>
          Boolean(creator.username) &&
          (Boolean(creator.bio?.trim()) || withActiveGoal.has(creator.id)),
      )
      .flatMap((creator) =>
        locales.map((locale) => ({
          url: canonicalUrl(`/t/${creator.username}`, locale),
          changeFrequency: "daily" as const,
          priority: 0.8,
          alternates: {
            languages: hreflangAlternates(`/t/${creator.username}`),
          },
        })),
      );
  } catch {
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages: MetadataRoute.Sitemap = staticRoutes.flatMap((route) =>
    locales.map((locale) => ({
      url: canonicalUrl(route, locale),
      changeFrequency: route === "/" ? ("weekly" as const) : ("monthly" as const),
      priority: route === "/" ? 1 : 0.7,
      alternates: {
        languages: hreflangAlternates(route),
      },
    })),
  );

  const blogEntries: MetadataRoute.Sitemap = articles.flatMap((article) =>
    locales.map((locale) => ({
      url: canonicalUrl(`/blog/${article.slug}`, locale),
      lastModified: new Date(`${article.updatedAt}T00:00:00Z`),
      changeFrequency: "yearly" as const,
      priority: 0.6,
      alternates: {
        languages: hreflangAlternates(`/blog/${article.slug}`),
      },
    })),
  );

  // Audience landing pages (ADR-021) come from the registry, not
  // staticRoutes — the registry is their single source of truth.
  const audienceEntries: MetadataRoute.Sitemap = audiences.flatMap(
    (audience) =>
      locales.map((locale) => ({
        url: canonicalUrl(`/for/${audience.slug}`, locale),
        changeFrequency: "monthly" as const,
        priority: 0.7,
        alternates: {
          languages: hreflangAlternates(`/for/${audience.slug}`),
        },
      })),
  );

  return [
    ...pages,
    ...audienceEntries,
    ...blogEntries,
    ...(await creatorEntries()),
  ];
}

import type { MetadataRoute } from "next";
import { getAllDocs } from "@/lib/docs/load";

const BASE = "https://www.lakupak.com";
const pages = [
  "landing",
  "landing/about",
  "landing/features",
  "landing/solutions",
  "landing/pricing",
  "docs",
];

export default function sitemap(): MetadataRoute.Sitemap {
  const entries: MetadataRoute.Sitemap = [];
  for (const locale of ["en", "id"] as const) {
    for (const page of pages) {
      const path = `/${locale}/${page}`;
      entries.push({
        url: `${BASE}${path}`,
        changeFrequency: page === "landing" ? "weekly" : "monthly",
        priority: page === "landing" ? 1 : page === "docs" ? 0.8 : 0.7,
        alternates: {
          languages: {
            en: `${BASE}/en/${page}`,
            id: `${BASE}/id/${page}`,
          },
        },
      });
    }
    for (const doc of getAllDocs(locale)) {
      const suffix = doc.slug.join("/");
      entries.push({
        url: `${BASE}/${locale}/docs/${suffix}`,
        changeFrequency: "monthly",
        priority: 0.6,
        alternates: {
          languages: {
            en: `${BASE}/en/docs/${suffix}`,
            id: `${BASE}/id/docs/${suffix}`,
          },
        },
      });
    }
  }
  return entries;
}

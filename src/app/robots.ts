import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: ["/id/landing", "/en/landing", "/id/docs", "/en/docs"],
      disallow: ["/api/", "/admin/", "/dashboard/", "/clients/", "/orders/", "/products/", "/sales/", "/settings/", "/login", "/register"],
    },
    sitemap: "https://www.lakupak.com/sitemap.xml",
    host: "https://www.lakupak.com",
  };
}

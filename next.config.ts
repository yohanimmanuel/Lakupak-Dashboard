import type { NextConfig } from "next";
import path from "path";

const withNextIntl = require('next-intl/plugin')({
  defaultLocale: 'en',
  locales: ['en', 'id']
});

const nextConfig: NextConfig = {
  /* config options here */
  // Parent repo has an orphan C:\Laku\package-lock.json; without this, Turbopack
  // treats C:\Laku as the workspace root and fails to resolve Dashboard node_modules
  // (tailwindcss, @apollo/server, etc.).
  turbopack: {
    root: path.join(__dirname),
  },
  async redirects() {
    return [
      {
        source: '/',
        destination: '/en/landing',
        permanent: false
      },
      {
        source: '/marketing',
        destination: '/sales',
        permanent: false,
      },
      {
        source: '/marketing/campaigns',
        destination: '/sales',
        permanent: false,
      },
      {
        source: '/marketing/campaigns/:path*',
        destination: '/sales',
        permanent: false,
      },
      {
        source: '/marketing/:path*',
        destination: '/sales/:path*',
        permanent: false,
      },
      {
        source: '/:locale/landing/features/marketing',
        destination: '/:locale/landing/features/sales',
        permanent: false,
      },
      {
        source: '/sales/campaigns',
        destination: '/sales',
        permanent: false,
      },
      {
        source: '/sales/campaigns/:path*',
        destination: '/sales',
        permanent: false,
      },
      {
        source: '/campaigns',
        destination: '/sales',
        permanent: false,
      },
      {
        source: '/campaigns/:path*',
        destination: '/sales',
        permanent: false,
      },
    ];
  },
  // Allow external connections for mobile development
  serverExternalPackages: ['@prisma/client', 'winston', 'pino'],
  // Configure Cloudinary images and Google profile images
  images: {
    // Cache stable optimized images for 31 days to reduce repeat transformations.
    minimumCacheTTL: 2678400,
    // Keep only three image quality tiers to reduce unique transformation variants.
    qualities: [60, 75, 90],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'lh3.googleusercontent.com',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        pathname: '/**',
      },
    ],
  },
};

export default withNextIntl(nextConfig);

import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  async redirects() {
    return [
      // English split into en-gb/en-us (ADR-028). Every previously published
      // URL lived under /en/, so those redirect permanently to the British
      // variant, which carries the same content they were indexed with.
      // Region routing for NEW visitors is hreflang plus locale detection, not
      // this redirect — a redirect that varied by geo would fragment the
      // canonical for a URL that search engines have already crawled.
      {
        source: "/en",
        destination: "/en-gb",
        permanent: true,
      },
      {
        source: "/en/:path*",
        destination: "/en-gb/:path*",
        permanent: true,
      },
    ];
  },
};

export default withNextIntl(nextConfig);

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingIncludes: {
    "/research": ["./.research-vault/**/*"],
    "/research/**/*": ["./.research-vault/**/*"],
    "/api/research/**/*": ["./.research-vault/**/*"],
  },
};

export default nextConfig;

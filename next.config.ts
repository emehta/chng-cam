import type { NextConfig } from "next";

/**
 * Reflections reads the camera, so it needs `camera=(self)` in the
 * Permissions-Policy header — without it the browser blocks
 * getUserMedia before the page can ask. The rest is the same baseline the
 * project was carved out of.
 */
const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;

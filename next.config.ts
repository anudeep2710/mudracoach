import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";

// Third-party origins the app really loads from:
// - cdn.jsdelivr.net: MediaPipe tasks-vision WASM loader + binary (see hooks/usePoseEngine.ts)
// - storage.googleapis.com: the pose landmarker model file
// - fonts.googleapis.com / fonts.gstatic.com: web fonts
// - wger.de: muscle pictures in the exercise "How to do it" fold-out (images only; see lib/wger.ts)
const JSDELIVR = "https://cdn.jsdelivr.net";
const GCS = "https://storage.googleapis.com";

const csp = [
  "default-src 'self'",
  // 'unsafe-inline' is needed for Next's inline bootstrap scripts; 'wasm-unsafe-eval' for MediaPipe's WASM.
  // 'unsafe-eval' is added in development only (React Refresh / next dev need it).
  `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' ${JSDELIVR} blob:${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://wger.de",
  // Bulbul audio is played from a data: URL.
  "media-src 'self' data: blob:",
  `connect-src 'self' ${JSDELIVR} ${GCS} data: blob:${isDev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=(self)" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Content-Security-Policy", value: csp },
];

const nextConfig: NextConfig = {
  // Do not announce the framework in every response.
  poweredByHeader: false,
  images: {
    unoptimized: true,
  },
  // Friendly entry points: the sign-in and sign-up forms live on the landing page.
  async redirects() {
    return [
      { source: "/login", destination: "/?auth=signin", permanent: false },
      { source: "/signin", destination: "/?auth=signin", permanent: false },
      { source: "/signup", destination: "/?auth=signup", permanent: false },
      { source: "/register", destination: "/?auth=signup", permanent: false },
    ];
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;

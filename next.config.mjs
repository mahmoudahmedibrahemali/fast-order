import { cpSync, mkdirSync } from "node:fs";
mkdirSync("public", { recursive: true });
for (const name of [
  "index.html",
  "policies.html",
  "order.js",
  "styles.css",
  "portal.css",
  "assets",
])
  cpSync(name, "public/" + name, { recursive: true });
export default {
  distDir: process.env.TEST_BUILD === "1" ? ".next-test" : ".next",
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  async rewrites() {
    return [
      { source: "/", destination: "/index.html" },
      ...["admin", "booster", "login"].map((x) => ({
        source: "/" + x,
        destination: "/dashboard",
      })),
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
        ],
      },
      {
        source: "/index.html",
        headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }],
      },
    ];
  },
};

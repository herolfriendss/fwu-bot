// Read by nitro at build time. Security headers for every response, including the
// static files under public/ (the console at /console/), which never reach src/server.ts.
export default {
  routeRules: {
    "/**": {
      headers: {
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self' https://discord.com",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
        "Strict-Transport-Security": "max-age=31536000",
      },
    },
    // La console est un seul fichier HTML statique, sans nom versionné : sans cet en-tête, un
    // navigateur peut garder une ancienne version (constaté le 12/12 : bandeau « Aperçu non
    // synchronisé » d'avant le 11/12). no-cache = toujours revalider (ETag), jamais périmé.
    "/console/**": {
      headers: { "Cache-Control": "no-cache" },
    },
  },
};

// Messages de la page /connexion pour chaque échec de la connexion Discord.
// Pur et partagé (client + tests) : aucun secret, seulement des codes d'erreur fixes.

/** Codes d'erreur OAuth renvoyés par Discord que la page sait expliquer (liste fermée). */
export const DISCORD_OAUTH_ERRORS = ["invalid_client", "invalid_grant", "invalid_request", "unauthorized_client", "unsupported_grant_type", "invalid_scope", "access_denied", "rate_limited", "consent_required", "interaction_required", "login_required"] as const;
export type DiscordOAuthError = (typeof DISCORD_OAUTH_ERRORS)[number];

/** Pur : ne garde qu'un code connu (jamais un texte libre venu de l'URL ou de Discord). */
export function safeOAuthDetail(value: unknown): DiscordOAuthError | null {
  return typeof value === "string" && (DISCORD_OAUTH_ERRORS as readonly string[]).includes(value) ? value as DiscordOAuthError : null;
}

const DETAIL: Record<DiscordOAuthError, string> = {
  invalid_client: "Discord refuse l'identifiant ou le secret de l'application : DISCORD_CLIENT_SECRET ne correspond pas à l'application de DISCORD_CLIENT_ID (secret régénéré, ou secret d'une autre application). Dans le portail développeur, sur la même application, onglet OAuth2 : « Reset Secret », puis colle la valeur dans Render (variable DISCORD_CLIENT_SECRET).",
  invalid_grant: "Discord refuse le code reçu : en général, l'adresse de retour ne correspond pas exactement. DISCORD_OAUTH_REDIRECT_URI sur Render doit être identique, caractère pour caractère, à une adresse de l'onglet OAuth2 › Redirects de la même application. Si c'est bien le cas, relance simplement la connexion (un code ne sert qu'une fois).",
  invalid_request: "Requête refusée par Discord : vérifie que DISCORD_OAUTH_REDIRECT_URI est complète (https://…/api/auth/discord/callback).",
  unauthorized_client: "Cette application Discord n'a pas le droit d'utiliser la connexion OAuth2 (application restreinte ou mise en quarantaine). Utilise une autre application pour le site : son ID dans DISCORD_CLIENT_ID et son secret dans DISCORD_CLIENT_SECRET.",
  unsupported_grant_type: "Discord refuse le type de connexion demandé : l'application est peut-être restreinte. Utilise une autre application pour le site.",
  invalid_scope: "Discord refuse les autorisations demandées. L'application est peut-être restreinte.",
  access_denied: "Discord a refusé l'autorisation (connexion annulée, ou application bloquée).",
  rate_limited: "Discord limite temporairement les connexions : réessaie dans une minute.",
  consent_required: "Discord demande d'autoriser l'application du site : relance la connexion et accepte l'écran d'autorisation.",
  interaction_required: "Discord demande une action de ta part : relance la connexion et accepte l'écran d'autorisation.",
  login_required: "Discord demande de te reconnecter : connecte-toi à Discord dans ce navigateur puis relance la connexion.",
};

const MESSAGES: Record<string, string> = {
  discord_denied: "La connexion Discord a été annulée.",
  invalid_callback: "Retour de Discord incomplet. Relance la connexion depuis cette page.",
  invalid_state: "La tentative de connexion a expiré ou a été ouverte dans un autre navigateur. Relance la connexion depuis cette page, dans le même onglet.",
  oauth_not_configured: "La connexion Discord n'est pas configurée sur le serveur (DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET ou DISCORD_OAUTH_REDIRECT_URI manquant sur Render).",
  token_exchange_failed: "Discord a refusé l'échange du code de connexion.",
  invalid_token_response: "Réponse inattendue de Discord. Réessaie.",
  identity_lookup_failed: "Discord n'a pas donné l'identité du compte. Réessaie.",
  invalid_identity: "Identité Discord invalide. Réessaie.",
  not_owner: "Ce compte Discord n'est pas le compte OWNER configuré. Connecte-toi avec le compte OWNER (Discord peut garder un autre compte ouvert dans ce navigateur), ou vérifie PND_OWNER_DISCORD_ID sur Render.",
  session_unavailable: "Session impossible à créer : SESSION_SECRET est absent ou trop court sur Render (32 caractères minimum).",
  oauth_failed: "Connexion impossible (erreur réseau ou serveur). Réessaie dans un instant.",
};

/** Pur : message affiché pour un code d'erreur et son détail Discord éventuel. */
export function describeOAuthError(code: string | undefined, detail?: string | null): string | null {
  if (!code) return null;
  const base = MESSAGES[code] ?? "Connexion impossible. Réessaie.";
  const known = safeOAuthDetail(detail);
  return known ? `${base} ${DETAIL[known]}` : base;
}

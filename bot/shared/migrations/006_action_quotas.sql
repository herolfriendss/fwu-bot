-- FWU — quotas par action (outils SYS+ / 6+ : WAKEUP, DOG, WAOUF, LOCKNAME…), réglables par
-- serveur, par rôle ou par membre. Aucune ligne = aucune limite supplémentaire (comportement
-- existant conservé). max_uses 0 = action interdite pour cette portée. Les usages réutilisent
-- quota_usage avec command = 'act:<action>'. Migration additive, sans perte de données.
CREATE TABLE action_quotas (
  guild_id        TEXT        NOT NULL,
  action          TEXT        NOT NULL CHECK (action ~ '^[a-z][a-z0-9-]{0,31}$'),
  scope           TEXT        NOT NULL CHECK (scope IN ('guild', 'role', 'user')),
  scope_id        TEXT        NOT NULL,
  max_uses        INTEGER     NOT NULL CHECK (max_uses BETWEEN 0 AND 1000),
  window_seconds  INTEGER     NOT NULL CHECK (window_seconds BETWEEN 60 AND 2592000),
  updated_by      TEXT        NOT NULL,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, action, scope, scope_id)
);

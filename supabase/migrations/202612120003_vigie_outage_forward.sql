-- Deuxième destination pour les pannes de bots : un POST JSON signé vers Vigie,
-- à côté du webhook Discord (qui reste la référence humaine).
-- L'URL et le secret viennent de ops_alert_settings, jamais du code.
-- Activation (à faire dans le SQL editor, pas dans le dépôt) :
--   update public.ops_alert_settings
--      set vigie_url = <url https>,
--          vigie_secret = <secret>,
--          vigie_auth_mode = signature ou bearer
--    where id = 1;
-- signature : en-tête vigie_signature_header (défaut X-Hub-Signature-256),
--   valeur sha256= + HMAC-SHA256 hex du texte JSON envoyé.
-- bearer : Authorization: Bearer <secret>, sans signature.
-- Sans URL ou sans secret, ce second envoi ne part pas. Le webhook Discord
-- n'est pas modifié. Aucun battement de cœur.

create extension if not exists pgcrypto with schema extensions;

alter table public.ops_alert_settings
  add column if not exists vigie_url text,
  add column if not exists vigie_secret text,
  add column if not exists vigie_signature_header text,
  add column if not exists vigie_auth_mode text;

update public.ops_alert_settings
   set vigie_signature_header = 'X-Hub-Signature-256'
 where vigie_signature_header is null;
update public.ops_alert_settings
   set vigie_auth_mode = 'signature'
 where vigie_auth_mode is null;

alter table public.ops_alert_settings
  alter column vigie_signature_header set default 'X-Hub-Signature-256',
  alter column vigie_auth_mode set default 'signature';

alter table public.ops_alert_settings drop constraint if exists ops_alert_settings_vigie_url_check;
alter table public.ops_alert_settings
  add constraint ops_alert_settings_vigie_url_check
  check (vigie_url is null or vigie_url ~ '^https://[^[:space:]]{8,500}$');

alter table public.ops_alert_settings drop constraint if exists ops_alert_settings_vigie_auth_mode_check;
alter table public.ops_alert_settings
  add constraint ops_alert_settings_vigie_auth_mode_check
  check (vigie_auth_mode in ('signature', 'bearer'));

-- Même protection que webhook_url : RLS déjà active, aucun accès anon/authenticated.
revoke all on public.ops_alert_settings from anon, authenticated;

-- La signature porte sur event::text, le même texte que pg_net envoie pour un body jsonb.
create or replace function public.post_vigie_webhook(
  target_url text,
  secret text,
  signature_header text,
  auth_mode text,
  event jsonb
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  raw_body text;
  header_name text;
  mode text;
  headers jsonb;
begin
  if target_url is null or secret is null or event is null then
    return;
  end if;
  if target_url !~ '^https://[^[:space:]]{8,500}$' then
    return;
  end if;
  raw_body := event::text;
  if position(secret in raw_body) > 0 or position(target_url in raw_body) > 0 then
    return;
  end if;
  mode := lower(btrim(coalesce(auth_mode, 'signature')));
  headers := jsonb_build_object('Content-Type', 'application/json');
  if mode = 'bearer' then
    headers := headers || jsonb_build_object('Authorization', 'Bearer ' || secret);
  else
    header_name := case
      when signature_header ~ '^[A-Za-z0-9-]{1,64}$' then signature_header
      else 'X-Hub-Signature-256'
    end;
    headers := headers || jsonb_build_object(
      header_name,
      'sha256=' || encode(
        extensions.hmac(convert_to(raw_body, 'UTF8'), convert_to(secret, 'UTF8'), 'sha256'),
        'hex'
      )
    );
  end if;
  perform net.http_post(
    url := target_url,
    body := event,
    headers := headers,
    timeout_milliseconds := 5000
  );
end;
$$;

revoke all on function public.post_vigie_webhook(text, text, text, text, jsonb) from public, anon, authenticated;

create or replace function public.check_bot_outages()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  cfg public.ops_alert_settings;
  bot record;
  st public.ops_bot_alert_state;
  is_down boolean;
  names jsonb := '{"primary":"Bot principal","guard":"GUARD","fdpdlavoc":"FDPDLAVOC","suckme":"SUCK ME","fisc":"LE FISC","investplus":"Invest +"}';
  label text;
  msg text;
  protection_down boolean;
  discord_on boolean;
  vigie_on boolean;
  event_type text;
  event_severity text;
  occurred text;
begin
  select * into cfg from public.ops_alert_settings where id = 1;
  if cfg is null then
    return;
  end if;
  discord_on := cfg.enabled and nullif(btrim(cfg.webhook_url), '') is not null;
  vigie_on := nullif(btrim(cfg.vigie_url), '') is not null and nullif(btrim(cfg.vigie_secret), '') is not null;
  if not discord_on and not vigie_on then
    return;
  end if;

  for bot in select id, connected, last_seen from public.bot_runtime_status loop
    is_down := not (bot.connected and bot.last_seen > now() - interval '3 minutes');
    select * into st from public.ops_bot_alert_state where id = bot.id;
    if st is null then
      insert into public.ops_bot_alert_state (id) values (bot.id) returning * into st;
    end if;
    label := coalesce(names ->> bot.id, bot.id);
    msg := null;
    event_type := null;
    if is_down then
      if st.down_since is null then
        update public.ops_bot_alert_state set down_since = now(), alerted = false where id = bot.id;
      elsif not st.alerted and st.down_since < now() - cfg.down_after then
        msg := '🔴 **' || label || '** ne répond plus depuis ' || to_char(st.down_since at time zone 'Europe/Paris', 'HH24:MI') || '. Sur le VPS : `pm2 logs` puis `pm2 restart`.';
        event_type := 'bot_down';
        update public.ops_bot_alert_state set alerted = true where id = bot.id;
      end if;
    elsif st.down_since is not null then
      if st.alerted then
        msg := '🟢 **' || label || '** est revenu.';
        event_type := 'bot_up';
      end if;
      update public.ops_bot_alert_state set down_since = null, alerted = false where id = bot.id;
    end if;
    if msg is not null and discord_on then
      perform net.http_post(
        url := cfg.webhook_url,
        body := jsonb_build_object('content', msg, 'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)),
        headers := '{"Content-Type":"application/json"}'::jsonb
      );
    end if;
    if event_type is not null and vigie_on then
      event_severity := case
        when event_type = 'bot_down' and bot.id in ('guard', 'primary', 'suckme') then 'urgent'
        else 'important'
      end;
      occurred := to_char(coalesce(st.down_since, now()) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"');
      perform public.post_vigie_webhook(
        cfg.vigie_url,
        cfg.vigie_secret,
        cfg.vigie_signature_header,
        cfg.vigie_auth_mode,
        jsonb_build_object(
          'schema', 1,
          'id', substring(encode(extensions.digest(convert_to(event_type || ':' || bot.id || ':' || coalesce(st.down_since::text, ''), 'UTF8'), 'sha256'), 'hex') from 1 for 32),
          'dedup_key', event_type || ':' || bot.id,
          'type', event_type,
          'severity', event_severity,
          'source_severity', case when event_type = 'bot_up' then 'notice' else 'critical' end,
          'category', 'system',
          'bot', bot.id,
          'guild_id', null,
          'actor_id', null,
          'target_id', null,
          'case_number', null,
          'title', case when event_type = 'bot_up' then label || ' est revenu' else label || ' ne répond plus' end,
          'summary', case
            when event_type = 'bot_up' then label || ' est de nouveau connecté.'
            else label || ' ne répond plus.'
          end,
          'link', null,
          'count', 1,
          'occurred_at', occurred,
          'sent_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
        )
      );
    end if;
  end loop;

  -- Plus aucune protection : GUARD et le bot principal (son relais) tombés en même temps.
  select bool_and(not (connected and last_seen > now() - interval '3 minutes')) into protection_down
    from public.bot_runtime_status where id in ('guard', 'primary');
  if protection_down then
    select * into st from public.ops_bot_alert_state where id = '_protection';
    if st is null then
      insert into public.ops_bot_alert_state (id, down_since) values ('_protection', now()) returning * into st;
    end if;
    if st.down_since is null then
      update public.ops_bot_alert_state set down_since = now() where id = '_protection';
    elsif not st.alerted and st.down_since < now() - interval '3 minutes' then
      if discord_on then
        perform net.http_post(
          url := cfg.webhook_url,
          body := jsonb_build_object('content', '🚨 Plus aucun bot de protection en ligne (GUARD et bot principal). Le serveur n''est protégé que par l''AutoMod de Discord.', 'allowed_mentions', jsonb_build_object('parse', '[]'::jsonb)),
          headers := '{"Content-Type":"application/json"}'::jsonb
        );
      end if;
      if vigie_on then
        perform public.post_vigie_webhook(
          cfg.vigie_url,
          cfg.vigie_secret,
          cfg.vigie_signature_header,
          cfg.vigie_auth_mode,
          jsonb_build_object(
            'schema', 1,
            'id', substring(encode(extensions.digest(convert_to('protection_down:' || coalesce(st.down_since::text, ''), 'UTF8'), 'sha256'), 'hex') from 1 for 32),
            'dedup_key', 'protection_down',
            'type', 'protection_down',
            'severity', 'urgent',
            'source_severity', 'critical',
            'category', 'system',
            'bot', 'primary',
            'guild_id', null,
            'actor_id', null,
            'target_id', null,
            'case_number', null,
            'title', 'Plus aucun bot de protection en ligne',
            'summary', 'GUARD et le bot principal ne répondent plus.',
            'link', null,
            'count', 1,
            'occurred_at', to_char(coalesce(st.down_since, now()) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
            'sent_at', to_char(now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
          )
        );
      end if;
      update public.ops_bot_alert_state set alerted = true where id = '_protection';
    end if;
  else
    update public.ops_bot_alert_state set down_since = null, alerted = false where id = '_protection';
  end if;
end;
$$;

revoke all on function public.check_bot_outages() from public, anon, authenticated;

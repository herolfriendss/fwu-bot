import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteNav } from "@/components/SiteNav";
import { queryOptions, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Activity, ArrowLeft, RefreshCw } from "lucide-react";
import { getDedicatedBotStatuses, getFleetRegistry, getRuntimeStatus } from "@/lib/bot-status.functions";
import { REGISTRY_LEVELS, type RegistryEntry, type RegistryLevel } from "@/lib/fleet-registry";
import { BOT_PROFILES } from "@/lib/bot-profiles";
import { connectionState, EVENT_LABELS, SANCTION_ACTIONS, type RuntimeStatus } from "@/lib/bot-status";
import { Button } from "@/components/ui/button";

const statusQuery = queryOptions({ queryKey: ["bot-runtime-status"], queryFn: () => getRuntimeStatus(), refetchInterval: 5_000, staleTime: 0 });
const registryQuery = queryOptions({ queryKey: ["fwu-fleet-registry"], queryFn: () => getFleetRegistry(), refetchInterval: 30_000, staleTime: 0 });
const botsQuery = queryOptions({ queryKey: ["fwu-dedicated-bots"], queryFn: () => getDedicatedBotStatuses(), refetchInterval: 15_000, staleTime: 0 });
export const Route = createFileRoute("/statut")({
  ssr: false,
  head: () => ({ meta: [
    { title: "Statut des bots — FWU V2" }, { name: "description", content: "Connexion Discord, dernière synchronisation et journal du bot hébergé sur Oracle." },
    { property: "og:title", content: "Statut des bots — FWU V2" }, { property: "og:description", content: "Suivi privé de la connexion et des événements du bot Discord." },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(statusQuery), component: StatusPage,
});
const date = (value: string | null | undefined) => value ? new Date(value).toLocaleString("fr-FR", { timeZone: "Europe/Paris" }) : "—";
function StatusPage() {
  const [now, setNow] = useState(0);
  const q = useSuspenseQuery({ ...statusQuery, refetchOnMount: false, refetchInterval: now ? 5_000 : false });
  const bots = useQuery(botsQuery);
  const registry = useQuery(registryQuery);
  useEffect(() => { setNow(Date.now()); const id = setInterval(() => setNow(Date.now()), 5_000); return () => clearInterval(id); }, []);
  const state = now ? connectionState(q.data, now) : "unknown";
  const label = !now ? "Vérification…" : state === "online" ? "Connecté" : state === "offline" ? "Déconnecté" : "Aucun signal reçu";
  return <div className="console-shell bg-background">
    <header className="console-header border-b border-border p-4 md:p-8"><div className="mx-auto flex max-w-6xl items-center gap-4">
      <Button asChild variant="ghost" size="icon"><Link to="/configuration" aria-label="Retour à la configuration"><ArrowLeft className="h-5 w-5" /></Link></Button>
      <h1 className="flex flex-1 items-center gap-2 text-xl font-semibold"><Activity className="h-5 w-5 text-primary" /> Statut des bots</h1>
      <Button variant="outline" size="icon" aria-label="Actualiser" title="Actualiser" disabled={q.isFetching} onClick={() => q.refetch()}><RefreshCw className="h-4 w-4" /></Button>
    </div></header>
    <SiteNav />
    <main className="console-content mx-auto max-w-6xl space-y-8 p-4 md:p-8">
      {q.isRefetchError && <p role="alert" className="text-destructive">Actualisation impossible : les dernières données reçues sont affichées.</p>}
      <section className="border-b border-border pb-8">
        <p className="mb-5 flex items-center gap-3 text-2xl font-semibold" role="status"><span className={`h-3 w-3 shrink-0 rounded-full ${state === "online" ? "bg-signal" : state === "offline" ? "bg-destructive" : "bg-muted-foreground"}`} />{label}</p>
        <dl className="grid gap-6 sm:grid-cols-3">
          <div><dt className="text-sm text-muted-foreground">Dernier signal</dt><dd className="mt-2 text-sm">{date(q.data?.lastSeen)}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Dernière synchronisation</dt><dd className="mt-2 text-sm">{date(q.data?.lastSync)}</dd></div>
          <div><dt className="text-sm text-muted-foreground">Démarrage du processus</dt><dd className="mt-2 text-sm">{date(q.data?.startedAt)}</dd></div>
        </dl>
        {!q.data && <p className="mt-6 text-sm text-muted-foreground">La version du bot sur Oracle doit être mise à jour pour transmettre son statut.</p>}
        {state === "offline" && <p className="mt-6 text-sm text-muted-foreground">Le bot signale une déconnexion ou n’a plus transmis de signal depuis plus de 70 secondes.</p>}
      </section>
      <section className="border-b border-border pb-8">
        <h2 className="mb-4 text-lg font-semibold">Les autres bots</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {(["guard", "fdpdlavoc", "suckme", "fisc", "investplus", "social", "event", "dispatch", "arcade", "authority"] as const).map((id) => {
            const profile = BOT_PROFILES[id];
            const bot = bots.data?.[id] ?? null;
            const botState = !now || !bot ? "unknown" : bot.connected && now - Date.parse(bot.lastSeen) <= 70_000 ? "online" : "offline";
            const statusLabel = botState === "online"
              ? "En ligne"
              : bot
                ? `Hors ligne depuis le ${date(bot.lastSeen)}`
                : profile.optional
                  ? "Facultatif · aucun signal reçu"
                  : "Jamais connecté : aucun signal reçu pour l’instant";
            return <li key={id} className="rounded-md border border-border p-3">
              <p className="flex items-center gap-2 font-medium"><span className={`h-2.5 w-2.5 shrink-0 rounded-full ${botState === "online" ? "bg-signal" : botState === "offline" ? "bg-destructive" : "bg-muted-foreground"}`} />{profile.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">{statusLabel}</p>
              <p className="mt-2 text-xs text-muted-foreground">{profile.summary}</p>
            </li>;
          })}
        </ul>
      </section>
      <RegistrySection entries={registry.data ?? null} failed={registry.isError} />
      <QuotaSection guilds={q.data?.guilds ?? []} />
      <SanctionSection guilds={q.data?.guilds ?? []} />
      <section><h2 className="mb-4 text-lg font-semibold">Journal du processus</h2><p className="mb-4 text-xs text-muted-foreground">50 derniers événements transmis · sans messages Discord ni données sensibles</p>
        {q.data?.events.length ? <ul className="divide-y divide-border">{[...q.data.events].reverse().map((e, i) => <li key={`${e.at}-${i}`} className="flex flex-wrap gap-x-6 gap-y-2 py-3 text-sm"><time className="font-mono text-xs text-muted-foreground">{date(e.at)}</time><span className={e.code.endsWith("error") ? "text-destructive" : "text-foreground"}>{EVENT_LABELS[e.code]}</span></li>)}</ul> : <p className="text-sm text-muted-foreground">Aucun événement reçu.</p>}
      </section>
    </main>
  </div>;
}

/** Console (mission 10) : quotas par serveur, transmis par le bot principal (comptes seulement). */
function QuotaSection({ guilds }: { guilds: RuntimeStatus["guilds"] }) {
  const withQuotas = guilds.filter((g) => g.quotas);
  return <section className="border-b border-border pb-8">
    <h2 className="mb-1 text-lg font-semibold">Quotas de modération</h2>
    <p className="mb-4 text-xs text-muted-foreground">Comptes seulement, recalculés toutes les 5 minutes par le bot principal · détail par membre avec <code className="font-mono">/quota</code> sur Discord</p>
    {withQuotas.length ? <ul className="grid gap-3 md:grid-cols-2">{withQuotas.map((g) => {
      const s = g.quotas!;
      const frozen = s.frozenUntil ? new Date(s.frozenUntil) : null;
      return <li key={g.id} className="rounded-md border border-border p-4">
        <p className="flex items-center justify-between gap-2 font-medium"><span>{g.name}</span>{frozen && <span className="rounded bg-destructive/15 px-2 py-0.5 text-xs text-destructive">Staff gelé jusqu’au {date(frozen.toISOString())}</span>}</p>
        <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">
          <QuotaStat label="Actions 24 h" value={s.actions24h} />
          <QuotaStat label="Staff actif 24 h" value={s.staff24h} />
          <QuotaStat label="Remboursées 24 h" value={s.refunded24h} />
          <QuotaStat label="Rôles à palier" value={s.mappedRoles} warn={s.mappedRoles === 0} />
          <QuotaStat label="Règles de quota" value={s.rules} warn={s.rules === 0} />
          <QuotaStat label="Exemptions" value={s.exemptions} />
        </dl>
        {(s.mappedRoles === 0 || s.rules === 0) && <p className="mt-3 text-xs text-muted-foreground">{s.mappedRoles === 0 ? "Aucun rôle n’a de palier : `/quota palier` sur Discord. " : ""}{s.rules === 0 ? "Aucune règle propre au serveur : les valeurs par défaut s’appliquent." : ""}</p>}
      </li>;
    })}</ul> : <p className="text-sm text-muted-foreground">Aucun résumé reçu : le bot principal doit tourner avec la base partagée et une version à jour.</p>}
  </section>;
}

function QuotaStat({ label, value, warn = false }: { label: string; value: number; warn?: boolean }) {
  return <div><dt className="text-xs text-muted-foreground">{label}</dt><dd className={`mt-1 font-mono text-lg ${warn ? "text-destructive" : ""}`}>{value.toLocaleString("fr-FR")}</dd></div>;
}

const LEVEL_LABELS: Record<RegistryLevel, string> = {
  declared: "Déclaré", process: "Processus", gateway: "Discord", installed: "Installé", configured: "Configuré", verified: "Vérifié",
};

/** Registre d'état (#245) : six niveaux par bot ; « ? » = inconnu, jamais compté comme faux. */
function RegistrySection({ entries, failed }: { entries: RegistryEntry[] | null; failed: boolean }) {
  const mark = (value: boolean | null) => value === true ? <span className="text-signal">✓</span> : value === false ? <span className="text-destructive">✗</span> : <span className="text-muted-foreground">?</span>;
  return <section className="border-b border-border pb-8">
    <h2 className="mb-1 text-lg font-semibold">Registre d’état</h2>
    <p className="mb-4 text-xs text-muted-foreground">✓ établi · ✗ en défaut · ? inconnu (aucun rapport). « Vérifié » n’est jamais calculé : il vient d’une recette.</p>
    {failed ? <p className="text-sm text-destructive">Registre indisponible pour le moment.</p> : !entries ? <p className="text-sm text-muted-foreground">Chargement…</p> :
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-2 pr-4 font-normal">Bot</th>{REGISTRY_LEVELS.map((level) => <th key={level} className="px-2 py-2 text-center font-normal">{LEVEL_LABELS[level]}</th>)}</tr></thead>
        <tbody className="divide-y divide-border">{entries.map((entry) => <tr key={entry.profile}><td className="py-2 pr-4">{entry.label}</td>{REGISTRY_LEVELS.map((level) => <td key={level} className="px-2 py-2 text-center font-mono">{mark(entry[level])}</td>)}</tr>)}</tbody>
      </table></div>}
  </section>;
}

const SANCTION_LABELS: Record<(typeof SANCTION_ACTIONS)[number], string> = {
  warn: "Avertissements", tempmute: "Mutes", unmute: "Démutes", kick: "Expulsions", ban: "Bans", unban: "Débans", blacklist: "Blacklists",
};

/** Console, deuxième écran : sanctions par serveur (comptes seulement, tous bots confondus). */
function SanctionSection({ guilds }: { guilds: RuntimeStatus["guilds"] }) {
  const withSanctions = guilds.filter((g) => g.sanctions);
  return <section className="border-b border-border pb-8">
    <h2 className="mb-1 text-lg font-semibold">Sanctions</h2>
    <p className="mb-4 text-xs text-muted-foreground">Comptes sur 7 jours, tous bots confondus · ni cible, ni modérateur, ni raison · détail avec <code className="font-mono">/casier</code> sur Discord</p>
    {withSanctions.length ? <ul className="grid gap-3 md:grid-cols-2">{withSanctions.map((g) => {
      const s = g.sanctions!;
      return <li key={g.id} className="rounded-md border border-border p-4">
        <p className="flex items-center justify-between gap-2 font-medium"><span>{g.name}</span><span className="text-xs text-muted-foreground">{s.total24h.toLocaleString("fr-FR")} sur 24 h · {s.total7d.toLocaleString("fr-FR")} sur 7 j</span></p>
        <dl className="mt-3 grid grid-cols-3 gap-3 text-sm">{SANCTION_ACTIONS.map((action) => <div key={action}><dt className="text-xs text-muted-foreground">{SANCTION_LABELS[action]}</dt><dd className="mt-1 font-mono text-lg">{s.byAction7d[action].toLocaleString("fr-FR")}</dd></div>)}</dl>
      </li>;
    })}</ul> : <p className="text-sm text-muted-foreground">Aucun résumé reçu : le bot principal doit tourner avec la base partagée et une version à jour.</p>}
  </section>;
}

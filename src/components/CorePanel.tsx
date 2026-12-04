import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BrainCircuit, KeyRound, LifeBuoy, ListChecks, ScrollText, Shield, ShieldAlert, Users, Workflow } from "lucide-react";
import { getActivitySnapshot } from "@/lib/activity.functions";
import { ACTIVITY_STALE_MS, type CoreSnapshot, type UsageSnapshot } from "@/lib/activity";
import { usageByBot } from "@/lib/command-usage";

// Read-only mirror of the bot's core figures. Everyday actions stay on Discord (/agents, /authority, /staff).
const n = (value: number) => value.toLocaleString("fr-FR");
const PROJECT_LABELS: Record<string, string> = {
  "growth-os": "GROWTH OS", insight: "INSIGHT", "staff-center": "STAFF CENTER", flow: "FLOW",
  authority: "AUTHORITY", sentinel: "SENTINEL", recovery: "RECOVERY", bilan: "Bilan général",
};
const STATUS_LABELS: Record<string, string> = {
  pending: "En attente", running: "En cours", done: "Terminée", partial: "Partielle", failed: "Échouée", cancelled: "Annulée",
};
const paris = (iso: string) => new Date(iso).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" });

export function CorePanel({ guildId }: { guildId: string }) {
  const fetchActivity = useServerFn(getActivitySnapshot);
  const q = useQuery({ queryKey: ["activity", guildId], queryFn: () => fetchActivity({ data: { guildId } }), staleTime: 60_000 });

  if (q.isLoading) return <p className="text-muted-foreground">Chargement…</p>;
  if (q.error) return <p className="text-destructive">{q.error.message}</p>;
  const core = q.data?.core;
  if (!q.data || !core) return (
    <section className="console-theme-panel space-y-2 p-4">
      <h3 className="font-semibold">Aucune donnée du cœur reçue</h3>
      <p className="text-sm text-muted-foreground">Le bot envoie ces chiffres avec l’instantané d’activité, toutes les 15 minutes. Si rien n’apparaît, la version du bot sur le VPS doit être mise à jour.</p>
    </section>
  );

  const captured = new Date(q.data.capturedAt);
  const stale = Date.now() - captured.getTime() > ACTIVITY_STALE_MS;

  return (
    <div className="space-y-5">
      <p className={`text-xs ${stale ? "font-medium text-foreground" : "text-muted-foreground"}`} role="status">
        {stale ? "Données anciennes : " : "Mis à jour le "}{captured.toLocaleString("fr-FR", { timeZone: "Europe/Paris" })} · lecture seule, les actions se font sur Discord.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Figure icon={ScrollText} label="Journal chaîné" value={core.audit ? (core.audit.intact ? "Intact" : "Rompu") : "—"} hint={core.audit ? `${n(core.audit.entries)} entrées` : "indisponible"} alert={core.audit ? !core.audit.intact : false} />
        <Figure icon={KeyRound} label="Dérogations AUTHORITY" value={core.authority ? n(core.authority.active) : "—"} hint={core.authority ? `actives · ${n(core.authority.pending)} en attente` : "indisponible"} alert={(core.authority?.pending ?? 0) > 0} />
        <Figure icon={Workflow} label="File de tâches" value={core.queue ? n(core.queue.pending + core.queue.running) : "—"} hint={core.queue ? `en cours · ${n(core.queue.dead)} abandonnées` : "indisponible"} alert={(core.queue?.dead ?? 0) > 0} />
        <Figure icon={ListChecks} label="Missions staff" value={core.staff ? n(core.staff.open) : "—"} hint={core.staff ? `ouvertes · ${n(core.staff.overdue)} en retard` : "indisponible"} alert={(core.staff?.overdue ?? 0) > 0} />
      </div>
      <Guardian guardian={core.guardian ?? null} backups={core.backups ?? null} />
      <div className="grid gap-5 lg:grid-cols-2">
        <Tickets tickets={core.tickets ?? null} />
        <Flow flow={core.flow ?? null} />
      </div>
      <Agents agents={core.agents} />
      <Security security={core.security7d} />
      <Usage usage={q.data.usage ?? null} />
    </div>
  );
}

function Usage({ usage }: { usage: UsageSnapshot | null }) {
  if (!usage) return (
    <section className="console-theme-panel space-y-1 p-4">
      <h3 className="font-semibold">Usage des commandes</h3>
      <p className="text-sm text-muted-foreground">Pas encore de chiffres : ils arrivent avec la mise à jour du bot sur le VPS et la base centrale.</p>
    </section>
  );
  const { truncated, bots } = usageByBot(usage);
  return (
    <section className="console-theme-panel space-y-3 p-4">
      <div>
        <h3 className="font-semibold">Usage des commandes — {usage.days} derniers jours</h3>
        <p className="text-xs text-muted-foreground">{n(usage.total)} utilisations (slash, préfixe et menu), totaux seulement : aucun membre identifié.{truncated ? " Échantillon borné aux 200 commandes les plus utilisées : la liste des commandes jamais utilisées est masquée." : ""}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {bots.filter((bot) => bot.total > 0 || (bot.unused?.length ?? 0) > 0).map((bot) => (
          <div key={bot.bot} className="rounded-md border border-border p-3 text-sm">
            <p className="mb-2 font-medium">{bot.label} <span className="text-muted-foreground">· {n(bot.total)}</span></p>
            {bot.top.length ? (
              <ol className="space-y-0.5">
                {bot.top.map((row) => <li key={row.command} className="flex justify-between gap-2"><span className="font-mono">/{row.command}</span><span className="text-muted-foreground">{n(row.count)} · {n(row.users)} membre{row.users > 1 ? "s" : ""}</span></li>)}
              </ol>
            ) : <p className="text-muted-foreground">Aucune utilisation.</p>}
            {bot.unused && bot.unused.length > 0 && <p className="mt-2 text-xs text-muted-foreground">Jamais utilisées : {bot.unused.map((name) => `/${name}`).join(", ")}</p>}
          </div>
        ))}
      </div>
    </section>
  );
}

function Agents({ agents }: { agents: CoreSnapshot["agents"] }) {
  return (
    <section className="console-theme-panel space-y-3 p-4">
      <h3 className="flex items-center gap-2 font-semibold"><BrainCircuit className="h-4 w-4" /> Missions des agents</h3>
      {!agents ? <p className="text-sm text-muted-foreground">Indisponible.</p> : (
        <>
          <dl className="grid grid-cols-3 gap-3 text-sm sm:grid-cols-6">
            {Object.entries(agents.counts).map(([status, value]) => (
              <div key={status}><dt className="text-muted-foreground">{STATUS_LABELS[status] ?? status}</dt><dd className="mt-1 font-mono text-lg">{n(value)}</dd></div>
            ))}
          </dl>
          {agents.recent.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wider text-muted-foreground"><th className="py-2 pr-3">N°</th><th className="pr-3">Projet</th><th className="pr-3">Statut</th><th className="pr-3">Créée</th><th>Terminée</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {agents.recent.map((m) => (
                    <tr key={m.number}>
                      <td className="py-2 pr-3 font-mono text-muted-foreground">#{m.number}</td>
                      <td className="pr-3">{PROJECT_LABELS[m.project] ?? m.project}</td>
                      <td className={`pr-3 ${m.status === "failed" || m.status === "partial" ? "font-medium text-foreground" : "text-muted-foreground"}`}>{STATUS_LABELS[m.status] ?? m.status}</td>
                      <td className="pr-3 font-mono text-xs">{paris(m.createdAt)}</td>
                      <td className="font-mono text-xs">{m.finishedAt ? paris(m.finishedAt) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="text-sm text-muted-foreground">Aucune mission. Lance-en une sur Discord avec <code className="font-mono">/agents mission</code>.</p>}
        </>
      )}
    </section>
  );
}

const SECURITY_LABELS = { warned: "Avertissements", muted: "Mises en sourdine", kicked: "Expulsions", banned: "Bannissements", quarantined: "Quarantaines" } as const;

function Security({ security }: { security: CoreSnapshot["security7d"] }) {
  return (
    <section className="console-theme-panel space-y-3 p-4">
      <h3 className="flex items-center gap-2 font-semibold"><ShieldAlert className="h-4 w-4" /> Sanctions · 7 jours</h3>
      {security ? (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
          {(Object.keys(SECURITY_LABELS) as (keyof typeof SECURITY_LABELS)[]).map((key) => (
            <div key={key}><dt className="text-muted-foreground">{SECURITY_LABELS[key]}</dt><dd className="mt-1 font-mono text-lg">{n(security[key])}</dd></div>
          ))}
        </dl>
      ) : <p className="text-sm text-muted-foreground">Indisponible : le journal d’événements n’existe pas encore sur ce serveur.</p>}
    </section>
  );
}

function Figure({ icon: Icon, label, value, hint, alert }: { icon: typeof BrainCircuit; label: string; value: string; hint: string; alert: boolean }) {
  return (
    <div className={`console-glass-tile p-4 ${alert ? "ring-1 ring-foreground/60" : ""}`}>
      <p className="flex items-center gap-2 text-xs uppercase tracking-wider text-muted-foreground"><Icon className="h-3.5 w-3.5" /> {label}</p>
      <p className="mt-2 font-mono text-2xl">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

const yesNo = (value: boolean | null, on: string, off: string) => (value === null ? "—" : value ? on : off);
const plural = (value: number, word: string) => `${n(value)} ${word}${value > 1 ? "s" : ""}`;
const maybe = (value: number | null) => (value === null ? "—" : n(value));

function Guardian({ guardian, backups }: { guardian: CoreSnapshot["guardian"] | null; backups: CoreSnapshot["backups"] | null }) {
  const days = backups?.lastAt ? Math.floor((Date.now() - Date.parse(backups.lastAt)) / 86_400_000) : null;
  return (
    <section className="console-theme-panel space-y-3 p-4">
      <h3 className="flex items-center gap-2 font-semibold"><Shield className="h-4 w-4" /> Guardian</h3>
      {guardian ? (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <Item label="Anti-raid" value={yesNo(guardian.raidActive, "Raid en cours", "Calme")} alert={guardian.raidActive === true} />
          <Item label="Verrouillage" value={yesNo(guardian.lockdownActive, "Actif", "Inactif")} alert={guardian.lockdownActive === true} />
          <Item label="En quarantaine" value={maybe(guardian.quarantined)} />
          <Item label="À examiner" value={guardian.reviewPending === null ? "—" : `${n(guardian.reviewPending)}${guardian.reviewHigh ? ` · ${n(guardian.reviewHigh)} élevés` : ""}`} alert={(guardian.reviewHigh ?? 0) > 0} />
          <Item label="Incidents ouverts" value={guardian.incidentsOpen === null ? "—" : `${n(guardian.incidentsOpen)}${guardian.incidentsCritical ? ` · ${n(guardian.incidentsCritical)} critiques` : ""}`} alert={(guardian.incidentsCritical ?? 0) > 0} />
          <Item label="Sauvegardes de structure" value={backups ? n(backups.count) : "—"} />
          <Item label="Dernière sauvegarde" value={backups?.lastAt ? paris(backups.lastAt) : backups ? "Aucune" : "—"} alert={backups !== null && (days === null || days > 30)} />
        </dl>
      ) : <p className="text-sm text-muted-foreground">Indisponible.</p>}
      <p className="text-xs text-muted-foreground">Les sauvegardes de structure (rôles et salons) se créent et se restaurent sur Discord avec les commandes GUARD.</p>
    </section>
  );
}

function Tickets({ tickets }: { tickets: CoreSnapshot["tickets"] | null }) {
  return (
    <section className="console-theme-panel space-y-3 p-4">
      <h3 className="flex items-center gap-2 font-semibold"><LifeBuoy className="h-4 w-4" /> Tickets</h3>
      {tickets ? (
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <Item label="Ouverts" value={n(tickets.open)} />
          <Item label="Sans preneur" value={n(tickets.unclaimed)} alert={tickets.unclaimed > 0} />
          <Item label="Ouverts · 7 j" value={n(tickets.opened7d)} />
          <Item label="Fermés · 7 j" value={n(tickets.closed7d)} />
          <Item label="Note moyenne · 30 j" value={tickets.averageRating30d === null ? "—" : `${tickets.averageRating30d.toLocaleString("fr-FR")} / 5`} />
          <Item label="Notes · 30 j" value={n(tickets.ratings30d)} />
        </dl>
      ) : <p className="text-sm text-muted-foreground">Indisponible : aucun ticket enregistré sur ce bot.</p>}
    </section>
  );
}

/** Joins and leaves per hour over 24 hours: two plain bars per hour, each labelled for screen readers. */
function Flow({ flow }: { flow: CoreSnapshot["flow"] | null }) {
  const hours = flow?.hours ?? [];
  const max = Math.max(1, ...hours.map((h) => Math.max(h.joins, h.leaves)));
  const hourLabel = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris" });
  const totals = hours.reduce((t, h) => ({ joins: t.joins + h.joins, leaves: t.leaves + h.leaves }), { joins: 0, leaves: 0 });
  return (
    <section className="console-theme-panel space-y-3 p-4">
      <h3 className="flex items-center gap-2 font-semibold"><Users className="h-4 w-4" /> Flux de membres · 24 h</h3>
      {flow && hours.length ? (
        <>
          <p className="text-sm text-muted-foreground">{plural(totals.joins, "arrivée")} · {plural(totals.leaves, "départ")}{flow.alerts7d !== null ? ` · ${plural(flow.alerts7d, "alerte")} de flux sur 7 jours` : ""}</p>
          <ol className="flex h-28 items-end gap-[3px]" aria-label="Arrivées et départs par heure sur 24 heures">
            {hours.map((h) => (
              <li key={h.hour} className="flex h-full flex-1 items-end gap-px" aria-label={`${hourLabel(h.hour)} : ${h.joins} arrivées, ${h.leaves} départs`}>
                <span className="block w-1/2 rounded-t-sm bg-primary/80" style={{ height: `${Math.max(h.joins ? 4 : 0, (h.joins / max) * 100)}%` }} />
                <span className="block w-1/2 rounded-t-sm bg-muted-foreground/50" style={{ height: `${Math.max(h.leaves ? 4 : 0, (h.leaves / max) * 100)}%` }} />
              </li>
            ))}
          </ol>
          <div className="flex justify-between text-xs text-muted-foreground"><span>{hourLabel(hours[0]!.hour)}</span><span><span className="mr-1 inline-block h-2 w-2 rounded-sm bg-primary/80" />arrivées <span className="ml-2 mr-1 inline-block h-2 w-2 rounded-sm bg-muted-foreground/50" />départs</span><span>{hourLabel(hours.at(-1)!.hour)}</span></div>
        </>
      ) : <p className="text-sm text-muted-foreground">Indisponible.</p>}
    </section>
  );
}

function Item({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return <div><dt className="text-muted-foreground">{label}</dt><dd className={`mt-1 font-mono text-lg ${alert ? "font-semibold text-foreground underline decoration-dotted underline-offset-4" : ""}`}>{value}</dd></div>;
}

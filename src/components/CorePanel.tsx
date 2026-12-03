import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { BrainCircuit, KeyRound, ListChecks, ScrollText, ShieldAlert, Workflow } from "lucide-react";
import { getActivitySnapshot } from "@/lib/activity.functions";
import { ACTIVITY_STALE_MS, type CoreSnapshot } from "@/lib/activity";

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
      <Agents agents={core.agents} />
      <Security security={core.security7d} />
    </div>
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

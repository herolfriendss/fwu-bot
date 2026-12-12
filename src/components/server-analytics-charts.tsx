import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell } from "recharts";

const tooltipStyle = { background: "var(--popover)", border: "1px solid var(--border)", borderRadius: "6px", color: "var(--popover-foreground)" };

type ChannelGroup = { name: string; fill: string; count: number };
type AuditBucket = { date: string; actions: number };

export function ChannelGroupsChart({ groups }: { groups: ChannelGroup[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={groups} layout="vertical" margin={{ left: 5, right: 20 }}>
        <XAxis type="number" allowDecimals={false} stroke="var(--muted-foreground)" fontSize={12} />
        <YAxis type="category" dataKey="name" width={118} tickLine={false} axisLine={false} stroke="var(--muted-foreground)" fontSize={11} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} formatter={(v: number) => [v, "Salons"]} />
        <Bar dataKey="count" radius={[0, 4, 4, 0]} maxBarSize={24}>
          {groups.map((g) => <Cell key={g.name} fill={g.fill} />)}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function AuditActivityChart({ buckets }: { buckets: AuditBucket[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={buckets} margin={{ left: -20, right: 8 }}>
        <CartesianGrid stroke="var(--border)" vertical={false} />
        <XAxis dataKey="date" tickFormatter={(v: string) => `${v.slice(8)}/${v.slice(5, 7)}`} stroke="var(--muted-foreground)" fontSize={11} minTickGap={24} />
        <YAxis allowDecimals={false} stroke="var(--muted-foreground)" fontSize={11} />
        <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--muted)" }} formatter={(v: number) => [v, "Actions"]} />
        <Bar dataKey="actions" fill="var(--chart-2)" radius={[4, 4, 0, 0]} maxBarSize={32} />
      </BarChart>
    </ResponsiveContainer>
  );
}

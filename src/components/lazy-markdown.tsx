import { lazy, Suspense, type ReactNode } from "react";
import type { Components } from "react-markdown";

const ReactMarkdown = lazy(() => import("react-markdown"));

export function LazyMarkdown({ children, components, fallback }: { children: string; components?: Components; fallback?: ReactNode }) {
  return (
    <Suspense fallback={fallback ?? <p className="text-sm text-muted-foreground" role="status">Mise en forme…</p>}>
      <ReactMarkdown components={components}>{children}</ReactMarkdown>
    </Suspense>
  );
}

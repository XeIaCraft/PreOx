"use client";

import { AlertOctagon, AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { Disclosure, Panel } from "@/components/preop/ui";
import type { PathwayStep, StepStatus } from "@/lib/preop/pathway";
import { cn } from "@/lib/utils";

const ICONS: Record<StepStatus, typeof Info> = { stop: AlertOctagon, todo: AlertTriangle, ok: CheckCircle2, info: Info };
const COLORS: Record<StepStatus, string> = { stop: "text-danger", todo: "text-accent", ok: "text-success", info: "text-foreground-subtle" };
const LEVEL: Record<"high" | "medium" | "info", string> = { high: "text-danger", medium: "text-accent", info: "text-foreground-subtle" };

/** La démarche clinique : une ligne par étape, son détail et ses sources à la demande. */
export function PathwayPanel({ steps }: { steps: PathwayStep[] }) {
  if (steps.length === 0) return null;
  return (
    <Panel title="Démarche clinique">
      <ol className="space-y-1">
        {steps.map((st, i) => {
          const Icon = ICONS[st.status];
          const line = (
            <span className="flex min-w-0 items-start gap-2">
              <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", COLORS[st.status])} />
              <span className="min-w-0">
                <span className="text-sm font-medium text-foreground">
                  {i + 1}. {st.title}
                </span>
                <span className="text-xs text-foreground-muted"> — {st.summary}</span>
              </span>
            </span>
          );
          return (
            <li key={st.id}>
              {st.items.length === 0 ? (
                <div className="px-1 py-0.5">{line}</div>
              ) : (
                <Disclosure initialOpen={st.status === "stop"} summary={line} summaryClassName="cursor-pointer list-none rounded px-1 py-0.5 hover:bg-surface-muted">
                  <ul className="ml-7 mt-1 space-y-1">
                    {st.items.map((x, k) => (
                      <li key={k} className="text-xs">
                        <span className={cn("font-medium", LEVEL[x.level])}>{x.text}</span>
                        {x.detail ? <span className="text-foreground-muted"> — {x.detail}</span> : null}
                        {x.source ? <span className="italic text-foreground-subtle"> · {x.source}</span> : null}
                      </li>
                    ))}
                  </ul>
                </Disclosure>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}

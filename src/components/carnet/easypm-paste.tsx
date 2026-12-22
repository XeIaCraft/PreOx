"use client";

import { useEffect, useRef } from "react";
import { useCarnet } from "@/components/carnet/carnet-provider";
import { useToast } from "@/components/ui/toast";
import { deleteRow, patchRow } from "@/lib/carnet/mutations";

/** First line of a copy made by EasyPM in MODOP (same as case-sheet/parse.ts, without loading it). */
const EASYPM = /^\s*EasyPM\s+·/m;

/**
 * Ctrl+V anywhere in the carnet of patients copied from MODOP by EasyPM (« 📋 »): each becomes a case done that day,
 * filled in by itself (lib/carnet/easypm.ts), with « Annuler » in the message.
 */
export function EasypmPaste() {
  const { data, plannedCases, commit, status } = useCarnet();
  const { toast } = useToast();
  const latest = useRef({ data, plannedCases, commit, toast });
  useEffect(() => {
    latest.current = { data, plannedCases, commit, toast };
  });

  useEffect(() => {
    if (!status.ready) return;
    const onPaste = (ev: ClipboardEvent) => {
      const text = ev.clipboardData?.getData("text") ?? "";
      if (!EASYPM.test(text)) return;
      ev.preventDefault();
      // The catalogue of interventions (and its reading) only now: the carnet's bundle stays small.
      void Promise.all([import("@/lib/carnet/easypm"), import("@/lib/carnet/operation-catalog")]).then(([m, cat]) => {
        const { data: d, plannedCases: planned, commit: apply, toast: say } = latest.current;
        const r = m.casesFromEasypm(text, d, cat.loadOperationCatalog(), planned);
        const done = r.added.length + r.confirmed.length;
        if (done) apply(r.mutations);
        const tutors = [...new Set(r.added.map((c) => c.tutor_id).filter(Boolean))]
          .map((id) => d.supervisors.find((s) => s.id === id))
          .filter(Boolean)
          .map((s) => `${s!.first_name} ${s!.last_name}`.trim());
        const parts = [
          done ? `${done} cas enregistré${done > 1 ? "s" : ""} dans le carnet${tutors.length ? ` (superviseur : ${tutors.join(", ")})` : ""}` : "Aucun cas ajouté",
          r.confirmed.length ? `${r.confirmed.length} préparé${r.confirmed.length > 1 ? "s" : ""} dans Préop confirmé${r.confirmed.length > 1 ? "s" : ""}` : "",
          r.unknownSupervisors.length ? `sénior « ${r.unknownSupervisors.join(", ")} » absent de vos superviseurs : à choisir` : "",
          r.skipped.length ? r.skipped.map((s) => `${s.initials} : ${s.reason}`).join(", ") : "",
        ].filter(Boolean);
        say(parts.join(" — ") + ".", {
          variant: done ? (r.unknownSupervisors.length ? "info" : "success") : "info",
          durationMs: 9000,
          ...(done
            ? {
                actionLabel: "Annuler",
                onAction: () => apply([...r.added.map((c) => deleteRow("cases", c.id)), ...r.confirmed.map((c) => patchRow("cases", c.id, c.before))]),
              }
            : {}),
        });
      });
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [status.ready]);
  return null;
}

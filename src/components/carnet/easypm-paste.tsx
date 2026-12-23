"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ClipboardPaste } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCarnet } from "@/components/carnet/carnet-provider";
import { useToast } from "@/components/ui/toast";
import { formatDateFr } from "@/lib/carnet/logic";
import { deleteRow, patchRow } from "@/lib/carnet/mutations";
import { cn } from "@/lib/utils";

/** First line of a copy made by EasyPM in MODOP (same as case-sheet/parse.ts, without loading it). */
const EASYPM = /^\s*EasyPM\s+·/m;

export interface EasypmOutcome {
  /** Cases recorded (new or confirmed). */
  done: number;
  /** Days of the cases recorded, to show them. */
  dates: string[];
  message: string;
}

/**
 * Patients copied from MODOP by EasyPM (« 📋 ») → cases done that day, filled in by themselves (lib/carnet/easypm.ts),
 * with « Annuler » in the message. Resolves to null when the text is not an EasyPM copy.
 */
function useEasypmImport() {
  const { data, plannedCases, commit, status } = useCarnet();
  const { toast } = useToast();
  const latest = useRef({ data, plannedCases, commit, toast });
  useEffect(() => {
    latest.current = { data, plannedCases, commit, toast };
  });

  const importText = useCallback(async (text: string): Promise<EasypmOutcome | null> => {
    if (!EASYPM.test(text)) return null;
    // The catalogue of interventions (and its reading) only now: the carnet's bundle stays small.
    const [m, cat] = await Promise.all([import("@/lib/carnet/easypm"), import("@/lib/carnet/operation-catalog")]);
    const { data: d, plannedCases: planned, commit: apply, toast: say } = latest.current;
    const r = m.casesFromEasypm(text, d, cat.loadOperationCatalog(), planned);
    const done = r.added.length + r.confirmed.length;
    if (done) apply(r.mutations);
    const tutors = [...new Set(r.added.map((c) => c.tutor_id).filter(Boolean))]
      .map((id) => d.supervisors.find((s) => s.id === id))
      .filter(Boolean)
      .map((s) => `${s!.first_name} ${s!.last_name}`.trim());
    const confirmedDates = r.confirmed
      .map((c) => planned.find((x) => x.id === c.id)?.case_date ?? d.cases.find((x) => x.id === c.id)?.case_date)
      .filter((x): x is string => !!x);
    const dates = [...new Set([...r.added.map((c) => c.case_date), ...confirmedDates])].sort();
    const parts = [
      done
        ? `${done} cas enregistré${done > 1 ? "s" : ""}${dates.length === 1 ? ` le ${formatDateFr(dates[0])}` : ""}${tutors.length ? ` (superviseur : ${tutors.join(", ")})` : ""}`
        : "Aucun cas ajouté",
      r.confirmed.length ? `${r.confirmed.length} préparé${r.confirmed.length > 1 ? "s" : ""} dans Préop confirmé${r.confirmed.length > 1 ? "s" : ""}` : "",
      r.unknownSupervisors.length ? `sénior « ${r.unknownSupervisors.join(", ")} » absent de vos superviseurs : à choisir` : "",
      r.skipped.length ? r.skipped.map((s) => `${s.initials} : ${s.reason}`).join(", ") : "",
    ].filter(Boolean);
    const message = parts.join(" — ") + ".";
    say(message, {
      variant: done ? (r.unknownSupervisors.length ? "info" : "success") : "info",
      durationMs: 9000,
      ...(done
        ? {
            actionLabel: "Annuler",
            onAction: () => apply([...r.added.map((c) => deleteRow("cases", c.id)), ...r.confirmed.map((c) => patchRow("cases", c.id, c.before))]),
          }
        : {}),
    });
    return { done, dates, message };
  }, []);

  return { ready: status.ready, importText };
}

/** Ctrl+V anywhere in the carnet of an EasyPM copy (the paste zone handles its own). */
export function EasypmPaste() {
  const { ready, importText } = useEasypmImport();
  useEffect(() => {
    if (!ready) return;
    const onPaste = (ev: ClipboardEvent) => {
      if (ev.defaultPrevented || (ev.target instanceof Element && ev.target.closest("[data-easypm-zone]"))) return;
      const text = ev.clipboardData?.getData("text") ?? "";
      if (!EASYPM.test(text)) return;
      ev.preventDefault();
      void importText(text);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [ready, importText]);
  return null;
}

/**
 * The visible paste zone (Saisie): a button that reads the clipboard, and a field to paste into (Ctrl+V, or a long
 * press → Coller on a phone, where there is no Ctrl+V). The cases are recorded at once, nothing else to click.
 */
export function EasypmImportCard({ onImported }: { onImported?: (outcome: EasypmOutcome) => void }) {
  const { ready, importText } = useEasypmImport();
  const [text, setText] = useState("");
  const [note, setNote] = useState<{ tone: "ok" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  const run = async (t: string) => {
    if (!t.trim() || busy) return;
    setBusy(true);
    try {
      const outcome = await importText(t);
      if (!outcome) {
        setNote({
          tone: "info",
          text: "Ce texte ne vient pas d'EasyPM. Dans MODOP : cochez les patients (ou « 📋 Salle »), « 📋 Copier pour PreOx », puis revenez coller ici.",
        });
        return;
      }
      setText("");
      setNote({ tone: outcome.done ? "ok" : "info", text: outcome.message });
      onImported?.(outcome);
    } finally {
      setBusy(false);
    }
  };

  const fromClipboard = async () => {
    let t = "";
    try {
      t = (await navigator.clipboard?.readText?.()) ?? "";
    } catch {
      t = "";
    }
    if (t.trim()) return run(t);
    // Reading refused (or not offered by this browser): paste by hand in the field.
    setNote({ tone: "info", text: "Le navigateur n'a pas donné le presse-papier : collez dans le champ (Ctrl+V, ou appui long → Coller)." });
    field.current?.focus();
  };

  return (
    <div data-easypm-zone className="space-y-2.5 rounded-[var(--radius-lg)] border border-primary/30 bg-primary-tint p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-foreground">Patients copiés depuis MODOP (EasyPM)</p>
        <Button size="sm" onClick={() => void fromClipboard()} disabled={!ready || busy}>
          <ClipboardPaste className="h-3.5 w-3.5" /> Coller les patients
        </Button>
      </div>
      <textarea
        ref={field}
        rows={2}
        value={text}
        disabled={!ready || busy}
        aria-label="Coller ici les patients copiés par EasyPM"
        placeholder="…ou collez ici (Ctrl+V, ou appui long → Coller) : un cas fait par patient, enregistré aussitôt."
        onPaste={(e) => {
          const t = e.clipboardData.getData("text");
          if (!EASYPM.test(t)) return;
          e.preventDefault();
          void run(t);
        }}
        onChange={(e) => {
          const t = e.target.value;
          // Inserted without a paste event (clipboard suggestion of a phone keyboard): read it all the same.
          if (EASYPM.test(t)) void run(t);
          else setText(t);
        }}
        className={cn(
          "w-full resize-y rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-foreground-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
        )}
      />
      {text.trim() && (
        <Button size="sm" variant="secondary" onClick={() => void run(text)} disabled={busy}>
          Lire
        </Button>
      )}
      <p className={note?.tone === "ok" ? "text-xs font-medium text-primary-strong" : "text-xs text-foreground-subtle"} aria-live="polite">
        {note?.text ??
          "Dans MODOP : cochez les patients (ou « 📋 Salle »), choisissez le sénior, « 📋 Copier pour PreOx ». Ici, chaque patient devient un cas fait, le sénior en superviseur."}
      </p>
    </div>
  );
}

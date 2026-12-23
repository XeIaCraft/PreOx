"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ClipboardPaste } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useCarnet } from "@/components/carnet/carnet-provider";
import { SupervisorPicker } from "@/components/carnet/supervisor-picker";
import { useToast } from "@/components/ui/toast";
import { formatDateFr, stageForDate } from "@/lib/carnet/logic";
import { deleteRow, patchRow } from "@/lib/carnet/mutations";
import { supervisorName } from "@/lib/carnet/referentiel";
import type { EasypmPatient } from "@/lib/carnet/easypm";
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

/** A copy read, waiting for its senior to be confirmed. */
interface Pending {
  text: string;
  patients: EasypmPatient[];
  suggestedTutor: string | null;
}

/**
 * Patients copied from MODOP by EasyPM → cases done that day (lib/carnet/easypm.ts). `prepare` reads the copy (null when
 * it is not one); `record` writes the cases with the seniors chosen, « Annuler » in the message.
 */
function useEasypmImport() {
  const { data, plannedCases, commit, status } = useCarnet();
  const { toast } = useToast();
  const latest = useRef({ data, plannedCases, commit, toast });
  useEffect(() => {
    latest.current = { data, plannedCases, commit, toast };
  });

  const prepare = useCallback(async (text: string): Promise<Pending | null> => {
    if (!EASYPM.test(text)) return null;
    // The import code (and later the catalogue of interventions) only now: the carnet's bundle stays small.
    const m = await import("@/lib/carnet/easypm");
    const preview = m.easypmPreview(text, latest.current.data);
    return preview.patients.length ? { text, ...preview } : null;
  }, []);

  const record = useCallback(async (text: string, tutors: (string | null)[]): Promise<EasypmOutcome> => {
    const [m, cat] = await Promise.all([import("@/lib/carnet/easypm"), import("@/lib/carnet/operation-catalog")]);
    const { data: d, plannedCases: planned, commit: apply, toast: say } = latest.current;
    const r = m.casesFromEasypm(text, d, cat.loadOperationCatalog(), planned, undefined, tutors);
    const done = r.added.length + r.confirmed.length;
    if (done) apply(r.mutations);
    const confirmedDates = r.confirmed
      .map((c) => planned.find((x) => x.id === c.id)?.case_date ?? d.cases.find((x) => x.id === c.id)?.case_date)
      .filter((x): x is string => !!x);
    const dates = [...new Set([...r.added.map((c) => c.case_date), ...confirmedDates])].sort();
    const parts = [
      done ? `${done} cas enregistré${done > 1 ? "s" : ""}${dates.length === 1 ? ` le ${formatDateFr(dates[0])}` : ""}` : "Aucun cas ajouté",
      r.confirmed.length ? `${r.confirmed.length} préparé${r.confirmed.length > 1 ? "s" : ""} dans Préop confirmé${r.confirmed.length > 1 ? "s" : ""}` : "",
      r.skipped.length ? r.skipped.map((s) => `${s.initials} : ${s.reason}`).join(", ") : "",
      r.toCheck.length ? `technique à vérifier (protocole et consignes post-op différents) : ${r.toCheck.map((t) => t.initials).join(", ")}` : "",
    ].filter(Boolean);
    const message = parts.join(" — ") + ".";
    say(message, {
      variant: done ? "success" : "info",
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

  return { ready: status.ready, prepare, record };
}

/**
 * The senior, asked at import (the carnet keeps none for the day): one for all — the one the copy names, else the last
 * one used — and an exception in one choice on the patient's line. Then one click records everything.
 */
export function EasypmReview({
  pending,
  record,
  onCancel,
  onDone,
}: {
  pending: Pending;
  record: (text: string, tutors: (string | null)[]) => Promise<EasypmOutcome>;
  onCancel: () => void;
  onDone: (outcome: EasypmOutcome) => void;
}) {
  const { data } = useCarnet();
  const [all, setAll] = useState<string | null>(pending.suggestedTutor);
  // A patient whose copy names another senior than the one proposed for all: that one, already set.
  const [except, setExcept] = useState<Record<number, string>>(() =>
    Object.fromEntries(pending.patients.filter((p) => p.hintedId && p.hintedId !== pending.suggestedTutor).map((p) => [p.index, p.hintedId!]))
  );
  const [busy, setBusy] = useState(false);

  const rows = pending.patients;
  const recordable = rows.filter((p) => !p.skip);
  const firstDate = recordable[0]?.date ?? rows[0]?.date ?? null;
  const stage = firstDate ? stageForDate(data.stages, firstDate) : null;
  const usage = useMemo(() => {
    const u = new Map<string, number>();
    for (const c of data.cases) if (c.tutor_id && (!stage || c.stage_id === stage.id)) u.set(c.tutor_id, (u.get(c.tutor_id) ?? 0) + 1);
    return u;
  }, [data.cases, stage]);
  const supervisors = useMemo(
    () => data.supervisors.filter((s) => !s.archived).sort((a, b) => (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) || a.last_name.localeCompare(b.last_name)),
    [data.supervisors, usage]
  );
  const days = [...new Set(recordable.map((p) => p.date).filter((x): x is string => !!x))];
  const rooms = [...new Set(recordable.map((p) => p.room).filter(Boolean))];
  const allName = supervisorName(data.supervisors.find((s) => s.id === all));
  const missing = recordable.filter((p) => !(except[p.index] || all)).length;

  const save = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const tutors: (string | null)[] = [];
      for (const p of rows) tutors[p.index] = except[p.index] || all || null;
      onDone(await record(pending.text, tutors));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-foreground">
        {recordable.length} patient{recordable.length > 1 ? "s" : ""}
        {days.length === 1 ? ` · ${formatDateFr(days[0])}` : ""}
        {rooms.length ? ` · salle${rooms.length > 1 ? "s" : ""} ${rooms.join(", ")}` : ""}
      </p>
      <div className="space-y-1.5">
        <p className="text-xs font-medium text-foreground-muted">Sénior pour tous</p>
        <SupervisorPicker value={all} onChange={setAll} hospital={stage?.hospital} usage={usage} placeholder="Rechercher ou ajouter le sénior…" />
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded-[var(--radius-md)] border border-border bg-surface">
        {rows.map((p) => (
          <li key={p.index} className={cn("flex flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-sm", p.skip && "text-foreground-subtle")}>
            <span className="w-9 shrink-0 font-mono text-xs font-semibold">{p.initials}</span>
            <span className="min-w-0 flex-1 truncate" title={p.done ? `${p.surgery} — fait : ${p.done}${p.mismatch ? ` (${p.mismatch})` : ""}` : p.surgery}>
              {p.surgery || "Intervention à préciser"}
              {p.verdict === "à vérifier" ? (
                <span className="block truncate text-xs text-danger" title={p.mismatch}>
                  ⚠ À vérifier — {p.mismatch}
                </span>
              ) : p.done ? (
                <span className="block truncate text-xs text-foreground-muted">
                  {p.verdict === "confirmé" ? "✓ Protocole et consignes post-op" : p.verdict === "consignes post-op" ? "Consignes post-op" : "Protocole"} : {p.done}
                </span>
              ) : null}
            </span>
            {p.skip ? (
              <span className="text-xs">{p.skip}</span>
            ) : (
              <Select
                value={except[p.index] ?? ""}
                onChange={(e) => {
                  const v = e.target.value;
                  setExcept((x) => {
                    const next = { ...x };
                    if (v) next[p.index] = v;
                    else delete next[p.index];
                    return next;
                  });
                }}
                aria-label={`Sénior pour ${p.initials}`}
                className={cn("h-9 w-auto max-w-[14rem] pr-7 text-xs", except[p.index] ? "border-primary font-medium text-primary-strong" : "text-foreground-muted")}
              >
                <option value="">{allName ? `Même sénior (${allName})` : "Sénior pour tous"}</option>
                {supervisors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {supervisorName(s)}
                  </option>
                ))}
              </Select>
            )}
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={() => void save()} disabled={busy || !recordable.length}>
          <Check className="h-4 w-4" /> Enregistrer {recordable.length} cas
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Annuler
        </Button>
        {missing > 0 && <span className="text-xs text-foreground-subtle">Sans sénior, un cas ne peut pas être présenté à la signature.</span>}
      </div>
    </div>
  );
}

/** Ctrl+V anywhere in the carnet of an EasyPM copy (the paste zone handles its own): the senior is asked in a window. */
export function EasypmPaste() {
  const { ready, prepare, record } = useEasypmImport();
  const [pending, setPending] = useState<Pending | null>(null);
  useEffect(() => {
    if (!ready) return;
    const onPaste = (ev: ClipboardEvent) => {
      if (ev.defaultPrevented || (ev.target instanceof Element && ev.target.closest("[data-easypm-zone]"))) return;
      const text = ev.clipboardData?.getData("text") ?? "";
      if (!EASYPM.test(text)) return;
      ev.preventDefault();
      void prepare(text).then((p) => p && setPending(p));
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [ready, prepare]);
  if (!pending) return null;
  return (
    <Modal title="Patients copiés depuis MODOP" description="Confirmez le sénior, puis enregistrez : un cas fait par patient." onClose={() => setPending(null)} size="md">
      <EasypmReview pending={pending} record={record} onCancel={() => setPending(null)} onDone={() => setPending(null)} />
    </Modal>
  );
}

/**
 * The visible paste zone (Saisie), whatever the day shown: a button that reads the clipboard, and a field to paste
 * into (Ctrl+V, or a long press → Coller on a phone). Then the senior to confirm, and one click records the cases.
 */
export function EasypmImportCard({ onImported }: { onImported?: (outcome: EasypmOutcome) => void }) {
  const { ready, prepare, record } = useEasypmImport();
  const [text, setText] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [note, setNote] = useState<{ tone: "ok" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);

  const run = async (t: string) => {
    if (!t.trim() || busy) return;
    setBusy(true);
    try {
      const p = await prepare(t);
      if (!p) {
        setNote({ tone: "info", text: "Ce texte ne vient pas d'EasyPM. Dans MODOP : « Copier » sur la salle (ou cochez des patients), puis revenez coller ici." });
        return;
      }
      setText("");
      setNote(null);
      setPending(p);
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
        {!pending && (
          <Button size="sm" onClick={() => void fromClipboard()} disabled={!ready || busy}>
            <ClipboardPaste className="h-3.5 w-3.5" /> Coller les patients
          </Button>
        )}
      </div>
      {pending ? (
        <EasypmReview
          pending={pending}
          record={record}
          onCancel={() => setPending(null)}
          onDone={(outcome) => {
            setPending(null);
            setNote({ tone: outcome.done ? "ok" : "info", text: outcome.message });
            onImported?.(outcome);
          }}
        />
      ) : (
        <>
          <textarea
            ref={field}
            rows={2}
            value={text}
            disabled={!ready || busy}
            aria-label="Coller ici les patients copiés par EasyPM"
            placeholder="…ou collez ici (Ctrl+V, ou appui long → Coller)."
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
            className="w-full resize-y rounded-[var(--radius-sm)] border border-border bg-surface px-3 py-2 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-foreground-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          />
          {text.trim() && (
            <Button size="sm" variant="secondary" onClick={() => void run(text)} disabled={busy}>
              Lire
            </Button>
          )}
          <p className={note?.tone === "ok" ? "text-xs font-medium text-primary-strong" : "text-xs text-foreground-subtle"} aria-live="polite">
            {note?.text ??
              "Dans MODOP, n'importe quel jour : « Copier » sur la salle (ou cochez des patients). Ici : collez, confirmez le sénior (un pour tous, exceptions possibles), enregistrez."}
          </p>
        </>
      )}
    </div>
  );
}

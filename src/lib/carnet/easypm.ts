// Several patients of a day copied from MODOP by EasyPM (« Copier » in the
// theatre schedule), pasted in the carnet: each becomes a case done that
// day — no draft to confirm. The senior is asked once at import (one for
// all, with exceptions: easypmPreview proposes it), the rest is filled in
// from what EasyPM copied and what the carnet already knows: the stage of
// that day, the senior as supervisor, the operation
// and its category (Préop's catalogue, else the cases already logged), the
// technique when the consultation says, under 4 from the age, the usual
// degree of participation. A case already in the carnet is not added
// twice; one prepared in Préop (planned) for the same patient that day is
// confirmed instead. Local and deterministic: nothing is sent anywhere
// but the carnet itself.

import type { SurgeryItem } from "@/lib/preop/catalog";
import { isEasypmText, parsePastedConsultations, type PastedConsultation } from "@/lib/preop/case-sheet/parse";
import { defaultParticipation, defaultTutorId, operationSuggestions, stageForDate, supervisorFromHint } from "./logic";
import { patchRow, putRow } from "./mutations";
import { caseFieldsFromSurgery, searchOperations } from "./operation-catalog";
import type { CarnetCase, CarnetData, CarnetMutation } from "./types";

export { isEasypmText };

export interface EasypmImport {
  mutations: CarnetMutation[];
  /** New cases. */
  added: CarnetCase[];
  /** Cases prepared in Préop (planned) now confirmed as done: their id and what they were before. */
  confirmed: { id: string; before: Partial<CarnetCase> }[];
  /** Patients left out, and why. */
  skipped: { initials: string; reason: string }[];
  /** Seniors named by EasyPM that match no supervisor of the carnet (left to choose). */
  unknownSupervisors: string[];
}

const fold = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** « 23/12/2026 » → « 2026-12-23 ». */
export function isoOf(date: string | undefined): string | null {
  const m = date?.match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (!m) return null;
  const y = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${y}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
}

/** The catalogue's intervention for the theatre schedule's wording: all of it, else its first words (« PTH G sous rachi » → « PTH G » → « PTH »). */
function catalogMatch(catalog: SurgeryItem[], wording: string): SurgeryItem | undefined {
  const words = wording.replace(/[()[\],;:+]/g, " ").split(/\s+/).filter(Boolean);
  for (let n = Math.min(words.length, 6); n >= 1; n--) {
    const q = words.slice(0, n).join(" ");
    if (n === 1 && q.length < 3) break;
    const hit = searchOperations(catalog, q, 1)[0];
    if (hit) return hit;
  }
  return undefined;
}

/** What the consultation says of the technique, as the carnet counts it (general anaesthesia when it says nothing). */
function techniqueOf(c: PastedConsultation, fromCatalog: { general_anesthesia?: boolean }): Pick<CarnetCase, "general_anesthesia" | "regional_types" | "technical_acts"> {
  const a = fold(c.anaesthesia ?? "");
  const regional: string[] = [];
  if (/rachi|spinale|\brpc\b/.test(a)) regional.push("rachianesthesie");
  if (/peridurale|\bapd\b|sequentielle/.test(a)) regional.push("peridurale");
  if (/plexus|interscal|axillaire|supraclav|infraclav/.test(a)) regional.push("plexus_brachial");
  if (/femoral|crural|poplit|sciatique|cheville|adducteur/.test(a)) regional.push("membre_inferieur");
  const block = /\balr\b|\bbloc\b|locoregionale/.test(a);
  const general = /\bag\b|generale|intubation|masque laryng/.test(a) || (!regional.length && !block && c.mode !== "sedation") || (!a && fromCatalog.general_anesthesia === true);
  return {
    general_anesthesia: general,
    regional_types: regional.length ? regional : block ? ["autre_alr"] : [],
    technical_acts: block || regional.some((r) => r === "plexus_brachial" || r === "membre_inferieur") ? ["echo_alr"] : [],
  };
}

/** One patient of the copy, as shown before recording (the senior to confirm). */
export interface EasypmPatient {
  /** Position in the copy (the key of the senior chosen for it). */
  index: number;
  initials: string;
  /** ISO day of the case, or null. */
  date: string | null;
  surgery: string;
  room: string;
  /** Senior named in the copy (planning of the room in EasyPM), if any. */
  supervisorHint: string;
  /** That senior among the carnet's supervisors. */
  hintedId: string | null;
  /** Why it will not be recorded, if so. */
  skip: string | null;
}

/**
 * What a copy holds, before recording: its patients, and the senior to propose for all — the one the copy names when
 * all name the same, else the most named, else the last one used on that stage (the carnet keeps no « senior of the
 * day »). The patients whose copy names another senior come with it (an exception, already set).
 */
export function easypmPreview(
  text: string,
  data: Pick<CarnetData, "stages" | "cases" | "supervisors">
): { patients: EasypmPatient[]; suggestedTutor: string | null } {
  const patients = parsePastedConsultations(text).map((c, index): EasypmPatient => {
    const initials = (c.initials || "").toUpperCase();
    const date = isoOf(c.plannedDate);
    const found = date ? stageForDate(data.stages, date) : null;
    const stage = found && date && found.start_date <= date ? found : null;
    const skip = !initials ? "patient sans nom" : !date ? "date de l'intervention inconnue" : !stage ? "aucun stage ce jour-là" : null;
    const hint = (c.supervisor || "").trim();
    return { index, initials: initials || "?", date, surgery: c.surgery.trim(), room: (c.room || "").trim(), supervisorHint: hint, hintedId: hint ? supervisorFromHint(data.supervisors, hint) : null, skip };
  });
  const counts = new Map<string, number>();
  for (const p of patients) if (p.hintedId && !p.skip) counts.set(p.hintedId, (counts.get(p.hintedId) ?? 0) + 1);
  const mostNamed = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const first = patients.find((p) => !p.skip && p.date);
  const stage = first?.date ? stageForDate(data.stages, first.date) : null;
  const lastUsed = stage
    ? [...data.cases].filter((c) => c.stage_id === stage.id && c.tutor_id && !c.planned).sort((a, b) => b.created_at.localeCompare(a.created_at))[0]?.tutor_id ?? null
    : null;
  const sameDay = stage && first?.date ? defaultTutorId(data.cases, stage.id, first.date) : null;
  return { patients, suggestedTutor: mostNamed ?? sameDay ?? lastUsed };
}

export function casesFromEasypm(
  text: string,
  data: Pick<CarnetData, "stages" | "cases" | "supervisors">,
  catalog: SurgeryItem[],
  plannedCases: CarnetCase[] = [],
  now: () => string = () => new Date().toISOString(),
  /** Senior chosen at import for each patient (by its position in the copy): it wins over the one the copy names. */
  tutors?: (string | null)[]
): EasypmImport {
  const out: EasypmImport = { mutations: [], added: [], confirmed: [], skipped: [], unknownSupervisors: [] };
  // The cases as they will be once this paste is applied (two identical patients in one paste: one case).
  const known = [...data.cases];
  for (const [index, c] of parsePastedConsultations(text).entries()) {
    const initials = (c.initials || "").toUpperCase();
    const date = isoOf(c.plannedDate);
    if (!initials) {
      out.skipped.push({ initials: "?", reason: "patient sans nom" });
      continue;
    }
    if (!date) {
      out.skipped.push({ initials, reason: "date de l'intervention inconnue" });
      continue;
    }
    // The stage of that day (or the last one started before it) — never one that started after the case.
    const found = stageForDate(data.stages, date);
    const stage = found && found.start_date <= date ? found : null;
    if (!stage) {
      out.skipped.push({ initials, reason: "aucun stage ce jour-là" });
      continue;
    }
    const chosen = tutors && index < tutors.length;
    const hinted = !chosen && c.supervisor ? supervisorFromHint(data.supervisors, c.supervisor) : null;
    if (!chosen && c.supervisor && !hinted && !out.unknownSupervisors.includes(c.supervisor)) out.unknownSupervisors.push(c.supervisor);
    const tutorId = chosen ? (tutors[index] ?? null) : (hinted ?? (c.supervisor ? null : defaultTutorId(known, stage.id, date)));

    // Prepared in Préop for this patient that day: confirmed, not doubled.
    const planned = plannedCases.find((p) => p.case_date === date && p.patient_initials.toUpperCase() === initials && !out.confirmed.some((x) => x.id === p.id));
    if (planned) {
      const patch: Partial<CarnetCase> = { planned: false, ...(planned.tutor_id && !chosen ? {} : { tutor_id: tutorId ?? planned.tutor_id }) };
      out.mutations.push(patchRow("cases", planned.id, patch));
      out.confirmed.push({ id: planned.id, before: { planned: true, tutor_id: planned.tutor_id } });
      continue;
    }

    const wording = c.surgery.trim();
    const item = wording ? catalogMatch(catalog, wording) : undefined;
    const fromCatalog: Partial<ReturnType<typeof caseFieldsFromSurgery>> = item ? caseFieldsFromSurgery(item) : {};
    const operation = wording || fromCatalog.operation || "Intervention à préciser";
    if (known.some((k) => k.case_date === date && k.patient_initials.toUpperCase() === initials && fold(k.operation) === fold(operation))) {
      out.skipped.push({ initials, reason: "déjà dans le carnet" });
      continue;
    }
    // Category: the catalogue's, else the one used last time for this wording, else « other procedures ».
    const previous = operationSuggestions(known, operation, 1).find((s) => fold(s.operation) === fold(operation));
    const row: CarnetCase = {
      id: crypto.randomUUID(),
      stage_id: stage.id,
      case_date: date,
      patient_initials: initials.slice(0, 8),
      operation,
      operation_category: fromCatalog.operation_category ?? previous?.last.operation_category ?? "X",
      pediatric_under_4: c.age !== undefined ? c.age < 4 : fromCatalog.pediatric_under_4 === true,
      ...techniqueOf(c, fromCatalog),
      other_labels: {},
      details: {},
      planned: false,
      off_record: false,
      participation: defaultParticipation(known, stage.id),
      tutor_id: tutorId,
      signature_id: null,
      notes: "",
      created_at: now(),
    };
    known.push(row);
    out.added.push(row);
    out.mutations.push(putRow("cases", row));
  }
  return out;
}

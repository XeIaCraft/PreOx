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
  /** Cases recorded whose anaesthesia record and post-op instructions differ: both kept, to check in the carnet. */
  toCheck: { initials: string; mismatch: string }[];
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

type Technique = Pick<CarnetCase, "general_anesthesia" | "regional_types" | "technical_acts" | "other_labels" | "details">;

/** Blocks named in the record, by where they are done. */
const UPPER_LIMB = /interscal|supraclav|infraclav|axillaire|plexus brachial/;
const LOWER_LIMB = /femoral|fascia iliaca|peng|adducteur|saphene|sciatique|poplite|cheville|obturateur|ipack|crural/;
/** The record's acts (EasyPM's list) → the carnet's procedures. */
const ACT_PROCEDURES: [RegExp, string][] = [
  [/^induction iv$/, "induction_iv"],
  [/^induction inhalatoire$/, "induction_inhalatoire"],
  [/^sequence rapide$/, "isr"],
  [/^aivoc$/, "induction_aivoc"],
  [/^masque facial$/, "masque_facial"],
  [/^masque larynge$/, "masque_larynge"],
  [/^intubation orotracheale$/, "iot"],
  [/^intubation nasotracheale$/, "int_nasotracheale"],
  [/^videolaryngoscope$/, "videolaryngoscope"],
  [/^fibroscopie$/, "fibro_vigile"],
  [/^double lumiere$/, "double_lumiere"],
  [/^oxygenation haut debit$/, "oxygenation_haut_debit"],
  [/^tracheotomie$/, "tracheotomie"],
  [/^halogene$/, "entretien_halogene"],
  [/^aivoc$/, "tiva"],
  [/^sedation$/, "sedation"],
  [/^ventilation spontanee$/, "vs"],
  [/^vvp$/, "vvp"],
  [/^catheter arteriel$/, "ktart"],
  [/^voie centrale$/, "kt_central"],
  [/^bis$/, "bis"],
  [/^curarimetrie$/, "tof"],
  [/^debit cardiaque$/, "debit_cardiaque"],
  [/^nirs$/, "nirs"],
  [/^eto$/, "ett"],
  [/^sonde gastrique$/, "sonde_gastrique"],
  [/^sonde urinaire$/, "sonde_urinaire"],
  [/^rechauffement$/, "rechauffement"],
  [/^echoguidage$/, "alr_echo"],
  [/^neurostimulation$/, "alr_neurostim"],
  [/^catheter perinerveux$/, "alr_catheter"],
  [/^rachi-peri combinee$/, "rachi_peri_combinee"],
  [/^pca$/, "pca"],
  [/^pcea$/, "pcea"],
  [/^infiltration$/, "infiltration_chir"],
  [/^extubation en salle$/, "extubation_salle"],
  [/^transfert usi$/, "transfert_si"],
];

/**
 * What was done, from the day's anaesthesia record (EasyPM read it in CARE for a past case): the technique, the regional
 * types and named blocks, the technical acts and the procedures — what the carnet asks, filled in. Null without a record.
 */
function techniqueFromRecord(c: PastedConsultation): Technique | null {
  if (!c.protocol && !c.acts?.length) return null;
  const acts = (c.acts ?? []).map(fold);
  const all = fold([c.protocol ?? "", ...(c.acts ?? [])].join(" ; "));
  const has = (a: string) => acts.includes(a);
  const blocks = acts.filter((a) => a.startsWith("bloc ")).map((a) => a.slice(5));
  const regional: string[] = [];
  if (has("rachi-peri combinee")) regional.push("rachianesthesie", "peridurale");
  if (has("rachianesthesie") || /rachi/.test(fold(c.protocol ?? ""))) regional.push("rachianesthesie");
  if (has("peridurale") || /peridurale/.test(fold(c.protocol ?? ""))) regional.push("peridurale");
  if (has("caudale")) regional.push("caudale");
  if (has("alriv")) regional.push("alriv");
  if (blocks.some((b) => UPPER_LIMB.test(b))) regional.push("plexus_brachial");
  if (blocks.some((b) => LOWER_LIMB.test(b))) regional.push("membre_inferieur");
  const others = (c.acts ?? []).filter((a) => /^bloc /i.test(a) && !UPPER_LIMB.test(fold(a)) && !LOWER_LIMB.test(fold(a))).map((a) => a.replace(/^bloc\s+/i, ""));
  if (others.length || (!regional.length && !blocks.length && /\balr\b|\bbloc\b|locoregionale/.test(fold(c.protocol ?? "")))) regional.push("autre_alr");
  const airway = ["intubation orotracheale", "intubation nasotracheale", "masque larynge", "masque facial", "videolaryngoscope", "fibroscopie", "double lumiere"].some(has);
  const general = /\(ag\)|\bag\b|generale/.test(fold(c.protocol ?? "")) || airway || has("halogene") || has("induction iv") || has("induction inhalatoire");
  const technical: string[] = [];
  if (has("voie centrale")) technical.push("voie_centrale");
  if (has("echoguidage") && (blocks.length || regional.some((r) => r !== "rachianesthesie" && r !== "peridurale"))) technical.push("echo_alr");
  else if (has("echoguidage") && (has("voie centrale") || has("catheter arteriel"))) technical.push("echo_vasculaire");
  if (has("eto")) technical.push("echo_cardiaque");
  if (has("fibroscopie")) technical.push("fibroscopie");
  if (has("videolaryngoscope")) technical.push("videolaryngoscope");
  if (/cormack (iii|iv)\b/.test(all) && !has("fibroscopie") && !has("videolaryngoscope")) technical.push("intubation_difficile_autre");
  const procedures = [...new Set(acts.flatMap((a) => ACT_PROCEDURES.filter(([re]) => re.test(a)).map(([, code]) => code)))];
  if (blocks.length && !procedures.includes("alr_catheter") && !procedures.includes("alr_single_shot")) procedures.push("alr_single_shot");
  return {
    general_anesthesia: general,
    regional_types: [...new Set(regional)],
    technical_acts: technical,
    other_labels: others.length ? { autre_alr: others.join(", ") } : {},
    details: procedures.length ? { procedures } : {},
  };
}

/** The day's post-op instructions (EasyPM's types: « AG », « Rachianesthésie », « Sédation »…) as the carnet counts them. */
function techniqueFromPostOp(types: string[]): Technique | null {
  const t = types.map(fold);
  if (!t.length) return null;
  const regional: string[] = [];
  if (t.includes("rachi-peri combinee")) regional.push("rachianesthesie", "peridurale");
  if (t.includes("rachianesthesie")) regional.push("rachianesthesie");
  if (t.includes("peridurale")) regional.push("peridurale");
  if (t.includes("caudale")) regional.push("caudale");
  if (t.includes("alriv")) regional.push("alriv");
  if (t.includes("alr")) regional.push("autre_alr");
  const procedures = [...(t.includes("sedation") ? ["sedation"] : []), ...(t.includes("rachi-peri combinee") ? ["rachi_peri_combinee"] : [])];
  return { general_anesthesia: t.includes("ag"), regional_types: [...new Set(regional)], technical_acts: [], other_labels: {}, details: procedures.length ? { procedures } : {} };
}

const NEURAXIAL = ["rachianesthesie", "peridurale", "caudale"];
const KIND_LABELS: Record<string, string> = { rachianesthesie: "rachianesthésie", peridurale: "péridurale", caudale: "caudale" };
/**
 * The main technique a source says, to compare them: AG and the neuraxial ones; a peripheral block only when it is the
 * technique (not the analgesia of an AG or a rachi); sedation only when nothing else was done.
 */
function mainKinds(t: Technique): string[] {
  const k: string[] = [];
  if (t.general_anesthesia) k.push("AG");
  t.regional_types.filter((r) => NEURAXIAL.includes(r)).forEach((r) => k.push(KIND_LABELS[r]));
  if (!k.length && t.regional_types.length) k.push("ALR");
  // Sedation alone: the carnet's « AG / sédation » code, the same as an AG
  if (!k.length && t.details.procedures?.includes("sedation")) k.push("AG");
  return [...new Set(k)].sort();
}

/** Both sources together: what either says was done (a block the record names wins over an unnamed « ALR »). */
function unionOf(record: Technique, postOp: Technique): Technique {
  const regional = [...record.regional_types];
  for (const r of postOp.regional_types) {
    if (r === "autre_alr" && regional.some((x) => !NEURAXIAL.includes(x))) continue;
    if (!regional.includes(r)) regional.push(r);
  }
  const procedures = [...new Set([...(record.details.procedures ?? []), ...(postOp.details.procedures ?? [])])];
  return { ...record, general_anesthesia: record.general_anesthesia || postOp.general_anesthesia, regional_types: regional, details: procedures.length ? { procedures } : {} };
}

/** How sure the carnet is of what was done. */
export type DoneVerdict = "confirmé" | "à vérifier" | "protocole" | "consignes post-op";
export interface DoneCheck {
  technique: Technique;
  verdict: DoneVerdict;
  /** « protocole : AG · consignes post-op : rachianesthésie » when the two sources differ. */
  mismatch: string;
}

/**
 * Double check of what was done: the day's anaesthesia record (technique, acts) against the day's post-op instructions
 * (type of anaesthesia). Same main technique: confirmed; different: both kept, to check; one alone: that one.
 */
export function whatWasDone(c: PastedConsultation): DoneCheck | null {
  const check = compare(c);
  return check ? { ...check, technique: asCarnetCode(check.technique) } : null;
}

/**
 * The technique as the carnet codes it: a sedation is ticked « AG / sédation » (one code with the AG), and a case always
 * has a technique (the server refuses one without: « AG / sédation », the form's default, when nothing else was read).
 */
function asCarnetCode<T extends Technique>(t: T): T {
  const sedation = t.details.procedures?.includes("sedation") ?? false;
  const none = !t.general_anesthesia && t.regional_types.length === 0 && t.technical_acts.length === 0;
  return sedation || none ? { ...t, general_anesthesia: true } : t;
}

function compare(c: PastedConsultation): DoneCheck | null {
  const record = techniqueFromRecord(c);
  const postOp = techniqueFromPostOp(c.postOp ?? []);
  const fromRecord = record ? mainKinds(record) : [];
  const fromPostOp = postOp ? mainKinds(postOp) : [];
  if (record && postOp && fromRecord.length && fromPostOp.length) {
    const same = fromRecord.join("+") === fromPostOp.join("+");
    return {
      technique: unionOf(record, postOp),
      verdict: same ? "confirmé" : "à vérifier",
      mismatch: same ? "" : `protocole : ${fromRecord.join(" + ")} · consignes post-op : ${fromPostOp.join(" + ")}`,
    };
  }
  if (record && (fromRecord.length || !postOp)) return { technique: postOp ? unionOf(record, postOp) : record, verdict: "protocole", mismatch: "" };
  if (postOp) return { technique: record ? unionOf(record, postOp) : postOp, verdict: "consignes post-op", mismatch: "" };
  return null;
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
  const general = /\bag\b|generale|intubation|masque laryng|sedation/.test(a) || c.mode === "sedation" || (!regional.length && !block) || (!a && fromCatalog.general_anesthesia === true);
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
  /** What the day's anaesthesia record says was done (« AG · Intubation nasotrachéale · VVP »), when EasyPM read it. */
  done: string;
  /** Double check with the post-op instructions (null: neither was read). */
  verdict: DoneVerdict | null;
  /** The two sources when they differ. */
  mismatch: string;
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
    const technique = c.protocol ? c.protocol.replace(/^.*\((AG|ALR)\).*$/i, "$1").replace(/\s+int$/i, "") : "";
    const fromRecord = [technique, ...(c.acts ?? []).filter((a) => !/^(VVP|Induction IV|Extubation en salle|Cormack I{1,2})$/.test(a) && fold(a) !== fold(technique))].filter(Boolean);
    const done = (fromRecord.length ? fromRecord : (c.postOp ?? [])).join(" · ");
    const check = whatWasDone(c);
    return {
      index,
      initials: initials || "?",
      date,
      surgery: c.surgery.trim(),
      room: (c.room || "").trim(),
      supervisorHint: hint,
      hintedId: hint ? supervisorFromHint(data.supervisors, hint) : null,
      skip,
      done,
      verdict: check?.verdict ?? null,
      mismatch: check?.mismatch ?? "",
    };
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
  const out: EasypmImport = { mutations: [], added: [], confirmed: [], skipped: [], unknownSupervisors: [], toCheck: [] };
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
    // What the day's anaesthesia record and post-op instructions say was done wins over what was planned or asked for.
    const check = whatWasDone(c);
    const record = check?.technique ?? null;
    if (check?.verdict === "à vérifier") out.toCheck.push({ initials, mismatch: check.mismatch });
    if (planned) {
      const patch: Partial<CarnetCase> = {
        planned: false,
        ...(planned.tutor_id && !chosen ? {} : { tutor_id: tutorId ?? planned.tutor_id }),
        ...(record ? { ...record, details: { ...planned.details, ...record.details } } : {}),
        ...(!record && !planned.general_anesthesia && !planned.regional_types.length && !planned.technical_acts.length ? { general_anesthesia: true } : {}),
      };
      out.mutations.push(patchRow("cases", planned.id, patch));
      out.confirmed.push({
        id: planned.id,
        before: {
          planned: true,
          tutor_id: planned.tutor_id,
          ...(record
            ? { general_anesthesia: planned.general_anesthesia, regional_types: planned.regional_types, technical_acts: planned.technical_acts, other_labels: planned.other_labels, details: planned.details }
            : {}),
        },
      });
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
      ...(record ?? {}),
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

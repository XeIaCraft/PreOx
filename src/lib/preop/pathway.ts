// Démarche clinique pas à pas : l'évaluation préanesthésique dans l'ordre où on la conduit —
// urgence et délais, cardiopathie instable, risque de l'intervention, risque du patient, examens ciblés,
// optimisation, traitements, technique, peropératoire, postopératoire (algorithme pas à pas de l'ESC/ESAIC
// 2022 ; évaluation adaptée à chaque patient, ESAIC 2025). Chaque étape tient en une ligne (statut, résumé) ;
// son détail reprend ce que le moteur a déjà calculé (points d'attention, examens, traitements, technique),
// avec sa source, et quelques preuves récentes vérifiées (Stop-or-Not 2024, POISE-3 2022, ACCP 2022,
// PAUSE 2019, HAS 2024, EAES/SAGES 2024, ESPEN 2021). Rien n'est inventé : une étape sans donnée le dit.

import type { AttentionPoint } from "./attention";
import type { ConsultationScores } from "./consultation-scores";
import { urgencyOf, type ConsultationState } from "./dossier";
import { autoExamState } from "./exams";
import { GUIDELINES, type GuidelineId } from "./guideline-refs";
import { has, qualified } from "./history";
import { treatmentMatches } from "./medications";
import type { TechniqueAdvice, TechniquePatient } from "./technique";

export type PathwayStepId = "timing" | "unstable" | "surgery" | "patient" | "exams" | "optimise" | "treatments" | "technique" | "intraop" | "postop";

/** stop : à régler avant une chirurgie programmée · todo : quelque chose à faire ou à vérifier · ok : rien à signaler · info : repères. */
export type StepStatus = "stop" | "todo" | "ok" | "info";

export interface PathwayItem {
  level: "high" | "medium" | "info";
  text: string;
  detail?: string;
  source?: string;
}

export interface PathwayStep {
  id: PathwayStepId;
  title: string;
  status: StepStatus;
  summary: string;
  items: PathwayItem[];
}

/** Un examen tel qu'il est montré (l'appelant peut avoir appliqué ses propres règles). */
export interface PathwayExam {
  label: string;
  status: "missing" | "requested" | "available" | "consider";
  code?: string;
}

/** Un traitement et son verdict ; `when` : la dernière prise ou la consigne datée. */
export interface PathwayTreatment {
  name: string;
  verdict: "stop" | "adapt" | "resume" | "continue" | "decide";
  when?: string;
}

export interface PathwayInput {
  consultation: ConsultationState;
  scores: ConsultationScores;
  points: AttentionPoint[];
  exams?: PathwayExam[];
  treatments?: PathwayTreatment[];
  technique?: TechniqueAdvice | null;
}

export const PATHWAY_TITLES: Record<PathwayStepId, string> = {
  timing: "Urgence et délai",
  unstable: "Cardiopathie instable",
  surgery: "Risque de l'intervention",
  patient: "Risque du patient",
  exams: "Examens ciblés",
  optimise: "Optimisation",
  treatments: "Traitements",
  technique: "Technique",
  intraop: "Pendant l'intervention",
  postop: "Après l'intervention",
};

const cite = (...ids: GuidelineId[]) => ids.map((k) => GUIDELINES[k].short).join(" ; ");
const n1 = (x: number) => String(Math.round(x * 10) / 10).replace(".", ",");
const RANK = { high: 0, medium: 1, info: 2 } as const;

// Les points d'attention, par moment : l'ordre de chaque liste est sa priorité ; un id finissant par « - » est un préfixe.
export const BEFORE_POINTS = ["cardiac-risk", "thrombotic-risk", "bp-180", "exam-chf", "exam-wheeze", "exam-diminished", "diabetes-plan", "haemostasis-disorder", "hemstop",
  "hit-plan", "penfast-", "anaphylaxis-plan", "osa-risk", "cond-", "tobacco", "alcohol", "cocaine", "opioid-use", "nutrition-grade", "delirium-screening", "electrolytes",
  "renal-plan", "contrast-kidney", "cirrhosis-plan", "steroid-cover", "pheo-plan", "carcinoid-plan", "sickle-plan", "thalassemia-plan", "pregnancy-plan", "preeclampsia-plan",
  "eye-drops", "lung"];
export const INTRAOP_POINTS = ["invasive-monitoring", "neurosurgery", "ortho-spine", "rsi", "airway", "mask", "lma-caution", "nasal-intubation", "one-lung", "mh-plan",
  "obesity-plan", "bleeding", "blood-plan", "blood-loss", "blood-products", "central-line", "carotid-surgery", "aortic-surgery", "thyroid-surgery", "hip-fracture", "cement",
  "tourniquet", "awareness-risk", "ponv", "hypothermia", "position-prone", "position-lateral", "position-sitting", "position-lithotomy", "nerve-injury", "antibioprophylaxis",
  "endocarditis-prophylaxis", "gastric-us", "laryngospasm", "la-overdose", "epidural-level", "hemodynamic-goals", "ix-"];
export const POSTOP_POINTS = ["extubation-risk", "osa-plan", "delirium", "motor-block", "analgesia-strategy", "expected-postop-pain", "chronic-postop-pain", "opioid-tolerance",
  "tonsil-bleed", "day-case"];
// Un seul point par thème (le sang : risque hémorragique, commande, pertes tolérables).
const THEMES: Record<string, string> = { bleeding: "sang", "blood-plan": "sang", "blood-loss": "sang", "blood-products": "sang" };

const place = (list: string[], id: string) => list.findIndex((x) => (x.endsWith("-") ? id.startsWith(x) : id === x));

/** Les points d'une liste, triés (niveau puis priorité), un par thème, au plus `max`. */
export function pickPoints(points: AttentionPoint[], list: string[], max = 5): AttentionPoint[] {
  const seen = new Set<string>();
  return points
    .filter((p) => place(list, p.id) >= 0 && !(p.id.startsWith("ix-") && p.level === "info"))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || place(list, a.id) - place(list, b.id))
    .filter((p) => {
      const t = THEMES[p.id] ?? p.id;
      if (seen.has(t)) return false;
      seen.add(t);
      return true;
    })
    .slice(0, max);
}

const fromPoint = (p: AttentionPoint): PathwayItem => ({ level: p.level, text: p.title, detail: p.detail, source: p.source });

const statusOf = (items: PathwayItem[], none: StepStatus = "ok"): StepStatus =>
  items.some((x) => x.level === "high") ? "stop" : items.some((x) => x.level === "medium") ? "todo" : items.length ? "info" : none;

const shortList = (xs: string[], max = 3) => (xs.length > max ? `${xs.slice(0, max).join(", ")} (+${xs.length - max})` : xs.join(", "));

const CARDIAC = ["coronary", "heart_failure", "valve", "aortic_stenosis", "mechanical_valve", "hcm", "pulmonary_hypertension", "congenital_heart", "arrhythmia", "pacemaker"];
const RISK: Record<string, string> = { low: "faible (< 1 %)", intermediate: "intermédiaire (1–5 %)", high: "élevé (> 5 %)" };
const GRADE: Record<string, string> = { minor: "mineure", intermediate: "intermédiaire", major: "majeure ou complexe" };
const BLEED: Record<string, string> = { minimal: "minime", low: "faible", high: "élevé" };

/** Les examens recommandés avec ce qu'en dit la consultation (à demander, demandé, disponible, non nécessaire). */
export function pathwayExams(c: ConsultationState, scores: ConsultationScores): PathwayExam[] {
  return scores.exams.recommendations.flatMap((e): PathwayExam[] => {
    const st = c.exams[e.code]?.status ?? autoExamState(e.code, c.patient)?.status ?? "todo";
    if (st === "not_needed") return [];
    const status = st === "todo" ? (e.strength === "recommended" ? "missing" : "consider") : st;
    return [{ label: e.label, code: e.code, status }];
  });
}

/** Le patient vu par les conseils de technique (technique.ts). */
export function pathwayTechniquePatient(c: ConsultationState, scores: ConsultationScores): TechniquePatient {
  const r = scores.results;
  const present = new Set(Object.entries(scores.conditions).filter(([, x]) => x?.present).map(([k]) => k));
  return {
    age: c.patient.age,
    bmi: scores.derived.bmi ?? undefined,
    conditions: present,
    treatments: c.treatments,
    emergency: urgencyOf(c.surgery) !== "elective",
    stopBang: r.stopBang.missing === 0 || r.stopBang.value >= 5 ? r.stopBang.value : undefined,
    apfel: r.apfel.missing === 0 ? r.apfel.value : undefined,
    difficultAirway: present.has("difficult_airway") || present.has("difficult_mask") || r.airway.level === "high",
  };
}

export function clinicalPathway(i: PathwayInput): PathwayStep[] {
  const c = i.consultation;
  const s = i.scores;
  const cond = s.conditions;
  const p = c.patient;
  const surg = c.surgery;
  const r = s.results;
  const urgent = !!surg.emergency || (surg.urgency !== undefined && surg.urgency !== "elective");
  const age = p.age;
  const takes = (atc: string) => c.treatments.some((t) => treatmentMatches(t, atc));
  const cardiac = CARDIAC.some((k) => has(cond, k) === true);
  const riskySurgery = surg.cardiacRisk === "intermediate" || surg.cardiacRisk === "high";
  const point = (id: string) => i.points.find((x) => x.id === id);
  const steps: PathwayStep[] = [];
  const step = (id: PathwayStepId, status: StepStatus, summary: string, items: PathwayItem[]) => steps.push({ id, title: PATHWAY_TITLES[id], status, summary, items });

  // 1. Urgence et délai : ce qui ferait reporter une chirurgie programmée.
  {
    const items: PathwayItem[] = [];
    if (!urgent) {
      if (qualified(cond, "coronary", "recent"))
        items.push({ level: "high", text: "Infarctus, stent ou pontage de moins de 3 mois : délai de la chirurgie et antiagrégants à décider avec le cardiologue", source: cite("esc2022") });
      if (qualified(cond, "stroke", "recent")) items.push({ level: "high", text: "AVC ou AIT de moins de 3 mois : discuter le report de la chirurgie programmée" });
      if (p.hba1c !== undefined && p.hba1c >= 8.5)
        items.push({ level: "high", text: `HbA1c ${n1(p.hba1c)} % (≥ 8,5 %) : reporter la chirurgie programmée si c'est sûr et faisable`, source: `${cite("esc2022")} (I B)` });
      if (has(cond, "covid_recent")) items.push({ level: "medium", text: "COVID-19 récent : pas de chirurgie programmée dans les 7 semaines, sauf si le report nuit davantage", source: "Anaesthesia 2022 (El-Boghdadly)" });
      if (qualified(cond, "asthma", "recent") || qualified(cond, "copd", "recent"))
        items.push({ level: "medium", text: "Exacerbation respiratoire récente : optimiser et reporter si possible" });
      if (qualified(cond, "vte", "recent")) items.push({ level: "medium", text: "Thrombose de moins de 3 mois : différer la chirurgie programmée si possible" });
      const bp = point("bp-180");
      if (bp) items.push(fromPoint(bp));
    }
    step(
      "timing",
      urgent ? "info" : statusOf(items),
      urgent
        ? "Urgence : pas d'examen qui retarde le geste sans changer la prise en charge"
        : items.length
          ? `${items.length} motif${items.length > 1 ? "s" : ""} de report à discuter`
          : surg.name
            ? "Chirurgie programmée : aucun motif de report relevé"
            : "Intervention non précisée",
      urgent ? [{ level: "info", text: "Chirurgie urgente : évaluer sans retarder le geste ; troponine et surveillance après", source: cite("esc2022") }] : items,
    );
  }

  // 2. Cardiopathie instable (ESC 2022) : avis cardiologique avant une chirurgie programmée.
  {
    const items: PathwayItem[] = [];
    const src = cite("esc2022");
    if (qualified(cond, "coronary", "severe")) items.push({ level: "high", text: "Angor d'effort léger ou de repos (CCS III–IV)", source: src });
    if (qualified(cond, "heart_failure", "severe")) items.push({ level: "high", text: "Insuffisance cardiaque sévère (NYHA IV ou FEVG < 30 %)", source: src });
    if (qualified(cond, "aortic_stenosis", "severe")) items.push({ level: "high", text: "Rétrécissement aortique serré ou symptomatique", source: src });
    if (qualified(cond, "arrhythmia", "poorlyControlled")) items.push({ level: "high", text: "Fibrillation atriale rapide (≥ 110/min) : contrôler la fréquence", source: src });
    if (qualified(cond, "pulmonary_hypertension", "severe")) items.push({ level: "high", text: "Hypertension pulmonaire sévère (classe OMS III–IV)", source: src });
    const chf = point("exam-chf");
    if (chf) items.push(fromPoint(chf));
    if (p.exam?.heart === "murmur" && has(cond, "aortic_stenosis") !== true && has(cond, "valve") !== true)
      items.push({ level: "medium", text: "Souffle non exploré : échocardiographie avant une chirurgie à risque", source: `${cite("esc2022")} ; ${cite("accAha2024")}` });
    if (p.exam?.heart === "irregular" && has(cond, "arrhythmia") !== true) items.push({ level: "medium", text: "Rythme irrégulier à l'examen : ECG" });
    step(
      "unstable",
      statusOf(items),
      items.some((x) => x.level === "high")
        ? "Avis cardiologique avant une chirurgie programmée"
        : items.length
          ? "Signe cardiaque à explorer"
          : cardiac
            ? "Cardiopathie connue, stable d'après la consultation"
            : "Aucune cardiopathie connue",
      items,
    );
  }

  // 3. Risque de l'intervention.
  {
    const items: PathwayItem[] = [];
    if (r.ariscat.label && (r.ariscat.level === "intermediate" || r.ariscat.level === "high"))
      items.push({ level: r.ariscat.level === "high" ? "medium" : "info", text: `ARISCAT ${r.ariscat.value} : ${r.ariscat.label.toLowerCase()} de complication respiratoire` });
    if (surg.rcriHighRisk) items.push({ level: "info", text: "Chirurgie à haut risque de l'indice de Lee (intrapéritonéale, intrathoracique ou vasculaire sus-inguinale)" });
    const known = !!(surg.cardiacRisk || surg.kce || surg.bleedingRisk);
    const parts = [
      surg.cardiacRisk ? `risque cardiaque ${RISK[surg.cardiacRisk]}` : "",
      surg.kce ? `chirurgie ${GRADE[surg.kce]}` : "",
      surg.bleedingRisk ? `risque hémorragique ${BLEED[surg.bleedingRisk]}` : "",
    ].filter(Boolean);
    step(
      "surgery",
      known ? "info" : "todo",
      known ? parts.join(" · ").replace(/^./, (x) => x.toUpperCase()) : surg.name ? "Intervention non reconnue : risques à préciser" : "Intervention non précisée",
      items,
    );
  }

  // 4. Risque du patient : ASA, indice de Lee, capacité fonctionnelle, fragilité.
  {
    const items: PathwayItem[] = [];
    const dasiAsked = Object.values(c.dasi ?? {}).some((v) => v !== undefined);
    const rcriValue = r.rcri.value;
    const needCapacity = riskySurgery && ((age ?? 0) >= 65 || rcriValue >= 1 || cardiac);
    if (dasiAsked)
      items.push({
        level: r.dasi.mets < 4 ? "medium" : "info",
        text: `DASI ${n1(r.dasi.value)} : ${n1(r.dasi.mets)} METs${r.dasi.mets < 4 ? " (< 4 : capacité faible, examens selon l'ESC)" : ""}`,
        source: cite("esc2022"),
      });
    else
      items.push({
        level: needCapacity ? "medium" : "info",
        text: "Capacité fonctionnelle non évaluée : DASI, ou monter deux étages sans s'arrêter",
        source: needCapacity ? cite("esc2022") : undefined,
      });
    if (age !== undefined && age >= 65) {
      if (c.frailty)
        items.push({ level: c.frailty >= 5 ? "medium" : "info", text: `Fragilité : Clinical Frailty Scale ${c.frailty}${c.frailty >= 5 ? " (fragile)" : ""}` });
      else items.push({ level: "medium", text: "Fragilité non cotée (Clinical Frailty Scale), cognition (Mini-Cog)", source: cite("delirium2023") });
    }
    const cr = point("cardiac-risk");
    if (cr) items.unshift(fromPoint(cr));
    if (r.stopBang.value >= 3 && has(cond, "osa") !== true)
      items.push({ level: r.stopBang.value >= 5 ? "medium" : "info", text: `STOP-Bang ${r.stopBang.value} : ${r.stopBang.label.toLowerCase()}` });
    const capacity = dasiAsked ? `${n1(r.dasi.mets)} METs` : "capacité non évaluée";
    step(
      "patient",
      statusOf(items, "info"),
      [s.asa ? `ASA ${s.asa}${c.asa ? "" : " (suggéré)"}` : "", `Lee ${rcriValue}`, capacity, age !== undefined && age >= 65 ? (c.frailty ? `CFS ${c.frailty}` : "fragilité non cotée") : ""]
        .filter(Boolean)
        .join(" · "),
      items,
    );
  }

  // 5. Examens ciblés (KCE 2016, ESC 2022).
  {
    const exams: PathwayExam[] =
      i.exams ??
      s.exams.recommendations.map((e) => ({ label: e.label, code: e.code, status: e.strength === "recommended" ? ("missing" as const) : ("consider" as const) }));
    const missing = exams.filter((e) => e.status === "missing");
    const available = exams.filter((e) => e.status === "available");
    const requested = exams.filter((e) => e.status === "requested");
    const consider = exams.filter((e) => e.status === "consider");
    const items: PathwayItem[] = missing.length ? [{ level: "medium", text: `À demander : ${missing.map((e) => e.label).join(", ")}` }] : [];
    const k = s.exams.kce;
    if (k?.scope && k.grade && k.asa) items.push({ level: "info", text: `Grille du KCE : chirurgie ${GRADE[k.grade]}, ASA ${k.asa}`, source: "KCE 2016" });
    if (consider.length) items.push({ level: "info", text: `À envisager : ${consider.map((e) => e.label).join(", ")}` });
    if (s.exams.notRoutine?.length) items.push({ level: "info", text: `Pas en routine : ${s.exams.notRoutine.join(", ")}`, source: "KCE 2016" });
    step(
      "exams",
      missing.length ? "todo" : "ok",
      missing.length
        ? `À demander : ${shortList(missing.map((e) => e.label))}`
        : requested.length || available.length
          ? [requested.length ? `Demandés : ${shortList(requested.map((e) => e.label))}` : "", available.length ? `Disponibles : ${shortList(available.map((e) => e.label))}` : ""].filter(Boolean).join(" · ")
          : "Aucun examen systématique",
      items,
    );
  }

  // 6. Optimisation avant l'intervention.
  {
    const items: PathwayItem[] = [];
    const anaemic = p.hb !== undefined && p.hb < (p.sex === "M" ? 13 : 12);
    const bleeding = surg.bleedingRisk === "high" || surg.kce === "major";
    if (anaemic)
      items.push({
        level: bleeding ? "medium" : "info",
        text: `Anémie (Hb ${n1(p.hb!)} g/dL) : bilan martial et correction bien avant l'intervention${bleeding ? " (risque hémorragique)" : ""}`,
        source: `${cite("pbmHas2024")} ; OMS`,
      });
    else if (p.hb === undefined && bleeding)
      items.push({ level: "medium", text: "Hémoglobine et bilan martial à obtenir tôt : chirurgie à risque hémorragique", source: cite("pbmHas2024") });
    if ((has(cond, "diabetes_oral") || has(cond, "diabetes_insulin")) && p.hba1c === undefined)
      items.push({ level: "medium", text: "Diabète : HbA1c de moins de 3 mois", source: `${cite("esc2022")} (I B)` });
    // Déjà dit ailleurs : PA (étape 1), insuffisance cardiaque (2), risque cardiaque (4), risque thrombotique (7) ; anémie et diabète ci-dessus.
    const elsewhere = new Set(["bp-180", "exam-chf", "cardiac-risk", "thrombotic-risk", ...(anaemic ? ["cond-anemia"] : []), ...(items.some((x) => /^Diabète/.test(x.text)) ? ["cond-diabetes_oral", "cond-diabetes_insulin"] : [])]);
    for (const pt of pickPoints(i.points.filter((x) => !elsewhere.has(x.id)), BEFORE_POINTS, 4)) items.push(fromPoint(pt));
    if (p.albumin !== undefined && p.albumin < 30 && !point("nutrition-grade"))
      items.push({ level: "medium", text: `Albumine ${n1(p.albumin)} g/L : risque nutritionnel, nutrition dès maintenant ; jeûne court, réalimentation précoce`, source: cite("espen2021") });
    if (age !== undefined && age >= 65 && surg.category === "A" && surg.kce === "major")
      items.push({
        level: "info",
        text: "Sujet âgé, chirurgie abdominale majeure : préhabilitation, arrêt du tabac et de l'alcool, correction de l'anémie ; réhabilitation améliorée et voie mini-invasive",
        detail: "Recommandations conditionnelles (niveau de preuve faible, sauf la réhabilitation améliorée en chirurgie colorectale).",
        source: cite("olderAdults2024"),
      });
    items.sort((a, b) => RANK[a.level] - RANK[b.level]);
    step("optimise", items.some((x) => x.level !== "info") ? "todo" : items.length ? "info" : "ok", items.length ? shortList(items.map((x) => x.text.split(" : ")[0]), 3) : "Rien à optimiser relevé", items);
  }

  // 7. Traitements : arrêts et adaptations datés, puis ce que disent les preuves récentes.
  {
    const t = i.treatments ?? [];
    const items: PathwayItem[] = [];
    for (const x of t.filter((x) => x.verdict === "stop" || x.verdict === "adapt" || x.verdict === "decide"))
      items.push({ level: x.verdict === "decide" ? "medium" : "info", text: `${x.name} : ${x.verdict === "stop" ? "arrêter" : x.verdict === "adapt" ? "adapter" : "à décider"}${x.when ? ` — ${x.when}` : ""}` });
    const thrombotic = point("thrombotic-risk");
    if (thrombotic) items.push(fromPoint(thrombotic));
    const doac = takes("B01AF") || takes("B01AE07");
    const af = has(cond, "arrhythmia") === true;
    if (doac && af)
      items.push({
        level: "info",
        text: "Fibrillation atriale sous AOD : pas de relais par héparine, pas de dosage ; arrêt selon le risque hémorragique et la clairance",
        detail: "PAUSE : AOD omis 1 jour avant un geste à faible risque hémorragique, 2 jours avant un geste à risque élevé ; repris 1 jour après, ou 2 à 3 jours après.",
        source: `${cite("accp2022")} (recommandation forte contre le relais) ; ${cite("pause2019")}`,
      });
    else if (takes("B01AA") && af && has(cond, "mechanical_valve") !== true)
      items.push({ level: "info", text: "AVK et fibrillation atriale : pas de relais par héparine", source: `${cite("accp2022")} (recommandation forte)` });
    if (takes("C09"))
      items.push({
        level: "info",
        text: "IEC ou sartan : poursuivre ou suspendre 48 h ne change pas les complications à 28 jours ; plus d'hypotension peropératoire s'ils sont poursuivis (54 % contre 41 %)",
        source: cite("stopOrNot2024"),
      });
    const stop = t.filter((x) => x.verdict === "stop").map((x) => x.name);
    const adapt = t.filter((x) => x.verdict === "adapt").map((x) => x.name);
    const decide = t.filter((x) => x.verdict === "decide").map((x) => x.name);
    step(
      "treatments",
      decide.length || stop.length || adapt.length ? "todo" : t.length ? "ok" : "info",
      [stop.length ? `Arrêter : ${shortList(stop)}` : "", adapt.length ? `Adapter : ${shortList(adapt)}` : "", decide.length ? `À décider : ${shortList(decide)}` : ""].filter(Boolean).join(" · ") ||
        (t.length
          ? `${t.length} traitement${t.length > 1 ? "s" : ""} poursuivi${t.length > 1 ? "s" : ""}`
          : c.treatments.length
            ? `${c.treatments.length} traitement${c.treatments.length > 1 ? "s" : ""} : voir les consignes`
            : c.noTreatment
              ? "Aucun traitement"
              : "Traitements non renseignés"),
      items,
    );
  }

  // 8. Technique.
  {
    const a = i.technique;
    const items: PathwayItem[] = [];
    if (a) {
      for (const o of a.options.filter((x) => x.level === "caution"))
        items.push({ level: "medium", text: `${o.label} : prudence`, detail: o.why.join(" ; "), source: o.refs.length ? cite(...o.refs) : undefined });
      for (const n of a.evidence) items.push({ level: n.level, text: n.text, source: n.refs.length ? cite(...n.refs) : undefined });
    }
    const usual = a?.options.filter((x) => x.level === "usual").map((x) => x.label) ?? [];
    const possible = a?.options.filter((x) => x.level === "possible").map((x) => x.label) ?? [];
    // The airway device is for a general anaesthesia : said so when the usual technique is a block
    const regionalFirst = !!a?.options.some((x) => x.level === "usual" && x.mode !== "general") && !a?.options.some((x) => x.level === "usual" && x.mode === "general");
    const airway = a?.airway ? `${regionalFirst ? "si AG : " : ""}${a.airway.device}${a.airway.rsi ? ", séquence rapide" : ""}` : "";
    step(
      "technique",
      items.some((x) => x.level === "medium" || x.level === "high") ? "todo" : "info",
      a ? [usual.length ? usual.join(" ou ") : possible.join(" ou "), airway].filter(Boolean).join(" · ") || "Selon l'intervention" : "Selon l'intervention",
      items,
    );
  }

  // 9. Pendant l'intervention.
  {
    const items = pickPoints(i.points, INTRAOP_POINTS, 5).map(fromPoint);
    if (surg.bleedingRisk === "high" && !items.some((x) => /tranexamique/i.test(`${x.text} ${x.detail ?? ""}`)))
      items.push({
        level: "info",
        text: "Acide tranexamique 1 g au début et 1 g à la fin : moins de saignements graves (9,1 % contre 11,7 %)",
        detail: "Non-infériorité cardiovasculaire non démontrée (POISE-3) : à peser après une thrombose ou un stent récents.",
        source: `${cite("poise3_2022")} ; ${cite("pbmHas2024")}`,
      });
    if (!point("hemodynamic-goals") && ((age ?? 0) >= 65 || cardiac || takes("C09")))
      items.push({ level: "info", text: "Pression artérielle moyenne ≥ 65 mmHg : éviter les baisses prolongées", source: cite("bp2019") });
    step("intraop", statusOf(items, "info") === "stop" ? "todo" : "info", items.length ? shortList(items.map((x) => x.text.split(" : ")[0]), 3) : "Surveillance standard", items);
  }

  // 10. Après l'intervention.
  {
    const items = pickPoints(i.points, POSTOP_POINTS, 4).map(fromPoint);
    const exams = i.exams ?? s.exams.recommendations.map((e) => ({ label: e.label, code: e.code, status: "missing" as const }));
    if (exams.some((e) => e.code === "troponin" || /troponine/i.test(e.label)))
      items.unshift({ level: "medium", text: "Troponine hs à J1 et J2 : dépister une atteinte myocardique silencieuse", source: `${cite("esc2022")} (I B)` });
    if (takes("B01AF") || takes("B01AE07")) items.push({ level: "info", text: "Reprise de l'AOD : J1 (risque hémorragique faible) ou J2–J3 (élevé)", source: cite("pause2019") });
    if (takes("C09")) items.push({ level: "info", text: "IEC ou sartan suspendu : le reprendre dès que possible", source: cite("esc2022") });
    if (i.technique?.prospect) items.push({ level: "info", text: `Analgésie : PROSPECT, ${i.technique.prospect.title} (${i.technique.prospect.year})` });
    step("postop", items.some((x) => x.level === "high" || x.level === "medium") ? "todo" : "info", items.length ? shortList(items.map((x) => x.text.split(" : ")[0]), 3) : "Surveillance standard", items);
  }

  return steps;
}

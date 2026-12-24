import { describe, expect, it } from "vitest";
import { attentionPoints } from "./attention";
import { DEFAULT_CATALOGS } from "./catalog-defaults";
import { consultationScores } from "./consultation-scores";
import { emptyConsultation, type ConsultationState } from "./dossier";
import { GUIDELINES } from "./guideline-refs";
import { clinicalPathway, PATHWAY_TITLES, pathwayExams, pathwayTechniquePatient, pickPoints, POSTOP_POINTS, type PathwayInput } from "./pathway";
import { techniqueAdvice } from "./technique";
import { surgeryFromItem } from "./surgery-search";

const surgeries = DEFAULT_CATALOGS.surgeries;
const surgery = (re: RegExp) => {
  const s = surgeries.find((x) => re.test(x.name));
  if (!s) throw new Error(`no surgery ${re}`);
  return surgeryFromItem(emptyConsultation().surgery, s);
};
const consult = (patch: Partial<ConsultationState>): ConsultationState => ({ ...emptyConsultation(), ...patch });
const run = (c: ConsultationState, extra: Partial<PathwayInput> = {}) => {
  const scores = consultationScores(c);
  return clinicalPathway({ consultation: c, scores, points: attentionPoints(c, scores), ...extra });
};
const stepOf = (steps: ReturnType<typeof run>, id: keyof typeof PATHWAY_TITLES) => steps.find((s) => s.id === id)!;

describe("clinical pathway: ten steps in the clinical order", () => {
  it("always ten steps, in order, each with a summary", () => {
    const steps = run(consult({ patient: { age: 40, sex: "F", weightKg: 60, heightCm: 165 }, surgery: surgery(/^arthroscopie du genou/i) }));
    expect(steps.map((s) => s.id)).toEqual(["timing", "unstable", "surgery", "patient", "exams", "optimise", "treatments", "technique", "intraop", "postop"]);
    expect(steps.every((s) => s.summary.length > 0 && s.title === PATHWAY_TITLES[s.id])).toBe(true);
    expect(stepOf(steps, "timing")).toMatchObject({ status: "ok", summary: "Chirurgie programmée : aucun motif de report relevé" });
    expect(stepOf(steps, "unstable").summary).toBe("Aucune cardiopathie connue");
  });

  it("reasons to postpone: recent stent, HbA1c ≥ 8.5 % (ESC 2022, I B), recent COVID", () => {
    const c = consult({
      patient: { age: 70, sex: "M", hba1c: 9.1 },
      conditions: { coronary: { present: true, recent: true }, diabetes_oral: { present: true }, covid_recent: { present: true } },
      surgery: surgery(/^prothèse totale de hanche$/i),
    });
    const t = stepOf(run(c), "timing");
    expect(t.status).toBe("stop");
    expect(t.summary).toBe("3 motifs de report à discuter");
    expect(t.items.map((x) => x.text).join(" | ")).toMatch(/stent.*\| HbA1c 9,1 %.*\| COVID-19/);
    expect(t.items[1].source).toBe("ESC 2022 (I B)");
  });

  it("emergency: no delaying test, no reason to postpone listed", () => {
    const c = consult({ patient: { age: 70, sex: "M", hba1c: 9.1 }, conditions: { diabetes_oral: { present: true } }, surgery: { ...surgery(/^prothèse totale de hanche$/i), emergency: true } });
    expect(stepOf(run(c), "timing")).toMatchObject({ status: "info", summary: "Urgence : pas d'examen qui retarde le geste sans changer la prise en charge" });
  });

  it("unstable heart (ESC 2022): severe aortic stenosis, fast AF → cardiology first", () => {
    const c = consult({
      patient: { age: 81, sex: "F" },
      conditions: { aortic_stenosis: { present: true, severe: true }, arrhythmia: { present: true, poorlyControlled: true } },
      surgery: surgery(/^prothèse totale de genou$/i),
    });
    const u = stepOf(run(c), "unstable");
    expect(u).toMatchObject({ status: "stop", summary: "Avis cardiologique avant une chirurgie programmée" });
    expect(u.items.map((x) => x.text)).toEqual(["Rétrécissement aortique serré ou symptomatique", "Fibrillation atriale rapide (≥ 110/min) : contrôler la fréquence"]);
  });

  it("patient risk: older patient, risky surgery → functional capacity and frailty to assess", () => {
    const c = consult({ patient: { age: 74, sex: "M", weightKg: 80, heightCm: 175 }, conditions: { hypertension: { present: true } }, surgery: surgery(/^colectomie$/i) });
    const p = stepOf(run(c), "patient");
    expect(p.status).toBe("todo");
    expect(p.summary).toMatch(/^ASA \d \(suggéré\) · Lee \d · capacité non évaluée · fragilité non cotée$/);
    expect(p.items[0]).toMatchObject({ level: "medium", source: "ESC 2022" });
    expect(p.items[1].source).toBe(GUIDELINES.delirium2023.short);
  });

  it("optimisation: anaemia before bleeding surgery (HAS 2024), HbA1c to get, older adults and major digestive surgery (EAES/SAGES 2024)", () => {
    const c = consult({ patient: { age: 76, sex: "F", hb: 10.8 }, conditions: { diabetes_oral: { present: true } }, surgery: surgery(/^colectomie$/i) });
    const o = stepOf(run(c), "optimise");
    expect(o.status).toBe("todo");
    const texts = o.items.map((x) => x.text);
    expect(texts.some((t) => /^Anémie \(Hb 10,8 g\/dL\) : bilan martial/.test(t))).toBe(true);
    expect(o.items.find((x) => /^Anémie/.test(x.text))!.source).toBe("HAS 2024 (gestion du sang) ; OMS");
    expect(texts).toContain("Diabète : HbA1c de moins de 3 mois");
    expect(o.items.find((x) => /préhabilitation/.test(x.text))!.source).toBe("EAES/SAGES 2024 (sujet âgé)");
  });

  it("treatments: dated stops from the caller; AF on DOAC → no bridging (ACCP 2022), PAUSE; RAS inhibitor → Stop-or-Not", () => {
    const c = consult({
      patient: { age: 72, sex: "M" },
      conditions: { arrhythmia: { present: true }, hypertension: { present: true } },
      treatments: [{ id: "a", atc: "B01AF02", name: "Apixaban" }, { id: "b", atc: "C09AA05", name: "Ramipril" }],
      surgery: surgery(/^prothèse totale de hanche$/i),
    });
    const steps = run(c, { treatments: [{ name: "Apixaban", verdict: "stop", when: "dernière prise dim. 08/11 08:00" }, { name: "Ramipril", verdict: "continue" }] });
    const t = stepOf(steps, "treatments");
    expect(t).toMatchObject({ status: "todo", summary: "Arrêter : Apixaban" });
    expect(t.items[0].text).toBe("Apixaban : arrêter — dernière prise dim. 08/11 08:00");
    expect(t.items.find((x) => /pas de relais/.test(x.text))!.source).toBe("ACCP 2022 (recommandation forte contre le relais) ; PAUSE 2019");
    expect(t.items.find((x) => /IEC ou sartan/.test(x.text))!.text).toMatch(/54 % contre 41 %/);
    const post = stepOf(steps, "postop").items.map((x) => x.text);
    expect(post).toEqual(expect.arrayContaining(["Reprise de l'AOD : J1 (risque hémorragique faible) ou J2–J3 (élevé)", "IEC ou sartan suspendu : le reprendre dès que possible"]));
  });

  it("intra- and postoperative: tranexamic acid when bleeding risk is high (POISE-3), troponin D1–D2 when recommended", () => {
    const c = consult({ patient: { age: 70, sex: "M" }, conditions: { coronary: { present: true } }, surgery: surgery(/^prothèse totale de hanche$/i) });
    const steps = run(c, { exams: [{ label: "Troponine hs (avant, puis J1 et J2)", code: "troponin", status: "missing" }] });
    const intra = stepOf(steps, "intraop").items;
    expect(intra.find((x) => /tranexamique/.test(x.text))?.source).toBe("POISE-3 2022 ; HAS 2024 (gestion du sang)");
    expect(stepOf(steps, "postop").items[0]).toMatchObject({ level: "medium", source: "ESC 2022 (I B)" });
    expect(stepOf(steps, "exams")).toMatchObject({ status: "todo", summary: "À demander : Troponine hs (avant, puis J1 et J2)" });
  });

  it("the consultation's exam states: requested and not needed are not « to request »", () => {
    const c = consult({ patient: { age: 70, sex: "M" }, conditions: { coronary: { present: true } }, surgery: surgery(/^prothèse totale de hanche$/i) });
    const scores = consultationScores(c);
    const codes = scores.exams.recommendations.filter((e) => e.strength === "recommended").map((e) => e.code);
    expect(codes).toEqual(expect.arrayContaining(["ecg", "fbc"]));
    const c2 = { ...c, exams: { ecg: { status: "requested" as const }, fbc: { status: "not_needed" as const } } };
    const ex = pathwayExams(c2, scores);
    expect(ex.find((e) => e.code === "ecg")!.status).toBe("requested");
    expect(ex.some((e) => e.code === "fbc")).toBe(false);
    const item = surgeries.find((x) => /^prothèse totale de hanche$/i.test(x.name));
    const steps = clinicalPathway({ consultation: c2, scores, points: attentionPoints(c2, scores), exams: ex, technique: techniqueAdvice(item, pathwayTechniquePatient(c2, scores)) });
    expect(stepOf(steps, "exams").items[0].text).not.toMatch(/ECG|Hémogramme/);
    expect(stepOf(steps, "technique").summary.length).toBeGreaterThan(0);
  });

  it("points by moment: one per theme, at most the limit", () => {
    const pts = [
      { id: "delirium", level: "medium" as const, title: "D", detail: "" },
      { id: "osa-plan", level: "high" as const, title: "O", detail: "" },
      { id: "cement", level: "high" as const, title: "C", detail: "" },
    ];
    expect(pickPoints(pts, POSTOP_POINTS).map((p) => p.id)).toEqual(["osa-plan", "delirium"]);
  });

  it("every cited reference exists with its PubMed identifier", () => {
    for (const k of ["esaic2025", "accAha2024", "stopOrNot2024", "poise3_2022", "accp2022", "pause2019", "pbmHas2024", "olderAdults2024", "espen2021"] as const)
      expect(GUIDELINES[k].pmid).toMatch(/^\d{8}$/);
  });
});

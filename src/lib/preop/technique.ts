// Which anaesthesia for this patient and this procedure — the techniques the
// procedure can be done under (catalogue), what the evidence says for this
// procedure (randomised trials, guidelines), and what the patient changes
// (antithrombotics, sleep apnoea, COPD, full stomach, difficult airway…).
// Each statement names its source (guideline-refs.ts, checked on PubMed);
// a statement resting on common practice says so (no reference). A reminder
// of the evidence, not a prescription: the team decides with the patient.

import type { SurgeryItem } from "./catalog";
import { fold } from "./catalog";
import type { GuidelineId } from "./guideline-refs";
import { airwayChoice, defaultSheetMode, sheetModes, type SheetMode } from "./anaesthesia-sheet";
import { prospectFor } from "./prospect";
import type { Protocol } from "./protocols";
import type { PatientTreatment } from "./rules/types";
import { treatmentMatches } from "./medications";

export type TechniqueLevel = "usual" | "possible" | "caution";

export interface TechniqueOption {
  mode: SheetMode;
  label: string;
  level: TechniqueLevel;
  /** Why caution (patient), or why it is the usual choice. */
  why: string[];
  refs: GuidelineId[];
}

export interface TechniqueNote {
  text: string;
  refs: GuidelineId[];
  level: "high" | "medium" | "info";
}

export interface TechniqueAdvice {
  options: TechniqueOption[];
  airway: { device: string; rsi: boolean; why: string[]; refs: GuidelineId[] } | null;
  /** Procedure-specific analgesia (PROSPECT, ESRA). */
  prospect: { title: string; year: number; pmid: string; regional: string[] } | null;
  /** What trials and guidelines say for this procedure. */
  evidence: TechniqueNote[];
  /** What this patient changes. */
  patient: TechniqueNote[];
}

export interface TechniquePatient {
  age?: number;
  bmi?: number;
  /** Condition codes present (history.ts). */
  conditions: Set<string>;
  treatments: PatientTreatment[];
  emergency?: boolean;
  stopBang?: number;
  apfel?: number;
  /** El-Ganzouri ≥ 4, or a known difficult intubation or mask ventilation. */
  difficultAirway?: boolean;
}

const LABELS: Record<SheetMode, string> = {
  general: "Anesthésie générale",
  neuraxial: "Rachianesthésie / péridurale",
  regional: "ALR périphérique",
  sedation: "Sédation (± ALR ou anesthésie locale)",
};
const DEVICES: Record<string, string> = {
  ett: "Intubation (IOT)",
  lma: "Masque laryngé de 2e génération",
  lma_or_ett: "Masque laryngé de 2e génération ou intubation",
  spontaneous: "Ventilation spontanée",
};

const HIP_FRACTURE = /col du femur|col femoral|fracture.*(hanche|femur proximal|extremite superieure du femur)|pertrochanter|sous-trochanter|intertrochanter|prothese intermediaire|hemiarthroplast/;
const CAROTID = /endarteriectomie carotid|chirurgie carotid/;
const INGUINAL = /hernie inguinale|hernie de l.aine|lichtenstein|shouldice/;
const CAESAREAN = /cesarienne/;
const SHOULDER = /epaule|coiffe|acromioplast|bankart|latarjet|prothese d.epaule/;

/** Anticoagulants and antiplatelets other than aspirin: neuraxial puncture and deep blocks only after their delay. */
const antithrombotic = (t: PatientTreatment[]) =>
  t.filter((x) => ["B01AA", "B01AE", "B01AF", "B01AB", "B01AC04", "B01AC22", "B01AC24", "B01AC05", "B01AC07"].some((a) => treatmentMatches(x, a)));

/** `protocol`: the reference protocol matched to the procedure (its techniques complete the catalogue's). */
export function techniqueAdvice(s: SurgeryItem | undefined, p: TechniquePatient, protocol: Protocol | null = null): TechniqueAdvice {
  const has = (c: string) => p.conditions.has(c);
  const name = fold(`${s?.name ?? ""} ${(s?.aka ?? []).join(" ")}`);
  const evidence: TechniqueNote[] = [];
  const patient: TechniqueNote[] = [];

  // --- Techniques the procedure can be done under (catalogue), the usual one first ---
  const modes = s ? sheetModes(s, protocol) : [];
  const usual = s ? defaultSheetMode(s, protocol) : undefined;
  const options: TechniqueOption[] = modes.map((m) => ({ mode: m, label: LABELS[m], level: m === usual && modes.length > 1 ? "usual" : "possible", why: [], refs: [] }));
  const opt = (m: SheetMode) => options.find((o) => o.mode === m);
  const caution = (m: SheetMode, why: string, refs: GuidelineId[]) => {
    const o = opt(m);
    if (!o) return;
    o.level = "caution";
    if (!o.why.includes(why)) o.why.push(why);
    for (const r of refs) if (!o.refs.includes(r)) o.refs.push(r);
  };
  const regionalPossible = !!(opt("neuraxial") || opt("regional"));

  // --- What the evidence says for this procedure ---
  if (HIP_FRACTURE.test(name)) {
    for (const o of options) if (o.mode === "general" || o.mode === "neuraxial") o.level = "possible";
    evidence.push({ level: "medium", refs: ["regain2021", "raga2022"], text: "Rachianesthésie ou AG : ni survie ni marche à 60 jours meilleures, délirium identique (sujets âgés) — choisir selon le patient." });
    evidence.push({ level: "medium", refs: ["hipBlocks2020"], text: "Bloc nerveux (fascia iliaca, fémoral, PENG) dès l'admission et pour l'installation : moins de douleur à la mobilisation, moins de confusion aiguë (NNT 12), probablement moins d'infections pulmonaires." });
  }
  if (CAROTID.test(name)) {
    evidence.push({ level: "medium", refs: ["gala2008"], text: "AG ou anesthésie locorégionale (bloc cervical) : pas de différence d'AVC, d'infarctus ni de décès à 30 jours — à décider au cas par cas avec le chirurgien et le patient." });
  }
  if (INGUINAL.test(name) && s?.approach !== "laparoscopic" && s?.approach !== "robotic") {
    evidence.push({ level: "medium", refs: ["herniaSurge2018"], text: "Voie ouverte : anesthésie locale recommandée si le chirurgien en a l'expérience ; AG suggérée plutôt qu'une rachianesthésie après 65 ans ; infiltration ou bloc de champ dans tous les cas." });
    if (p.age !== undefined && p.age >= 65) caution("neuraxial", "après 65 ans, AG suggérée plutôt qu'une rachianesthésie (cure de hernie)", ["herniaSurge2018"]);
  }
  if (CAESAREAN.test(name)) {
    const o = opt("neuraxial");
    if (o) o.level = "usual";
    evidence.push({ level: "medium", refs: ["obstetric2016"], text: "Anesthésie neuraxiale préférée à l'AG pour la plupart des césariennes." });
  }
  const pr = s ? prospectFor(s) : undefined;

  // --- What the patient changes ---
  const at = antithrombotic(p.treatments);
  if (at.length && regionalPossible) {
    const names = at.map((t) => t.name).join(", ");
    // Scheduled surgery : the drug is stopped beforehand, so the neuraxial block stays an option once the delay is
    // respected (it often is the best one : knee, hip) ; in an emergency the delay cannot be waited for
    if (p.emergency) {
      caution("neuraxial", `${names} : ponction ou bloc profond seulement après le délai d'arrêt (voir Traitements)`, ["alrEsaic2022"]);
      patient.push({ level: "high", refs: ["alrEsaic2022"], text: `${names} : rachianesthésie, péridurale et bloc profond seulement après le délai d'arrêt ; bloc superficiel compressible possible.` });
    } else {
      const o = opt("neuraxial");
      if (o) o.why.push(`${names} : après le délai d'arrêt avant une ponction (voir Traitements)`);
      patient.push({ level: "medium", refs: ["alrEsaic2022"], text: `${names} : rachianesthésie, péridurale et bloc profond possibles si l'arrêt respecte le délai avant une ponction (souvent plus long que pour la chirurgie) ; sinon AG ou bloc superficiel compressible.` });
    }
  }
  if (has("thrombocytopenia") && regionalPossible) {
    caution("neuraxial", "thrombopénie : numération récente avant toute ponction", has("pregnancy") ? ["platelets2021"] : []);
  }
  if (has("aortic_stenosis") || has("hcm")) {
    caution("neuraxial", "sténose aortique ou cardiomyopathie obstructive : rachianesthésie en injection unique mal tolérée (vasoplégie brutale) — installation titrée (péridurale, rachianesthésie continue) ou AG avec pression artérielle invasive", ["manual"]);
  }
  const osa = has("osa") || (p.stopBang !== undefined && p.stopBang >= 5);
  if (osa) {
    patient.push({ level: "medium", refs: ["osaAsa2014", "osa2018"], text: `${has("osa") ? "SAOS" : `SAOS probable (STOP-Bang ${p.stopBang})`} : ALR ou anesthésie locale quand elle convient ; une AG avec voies aériennes protégées vaut mieux qu'une sédation profonde sans protection ; capnographie sous sédation, opioïdes réduits.` });
    caution("sedation", "SAOS : sédation légère sous capnographie, sinon AG avec voies aériennes protégées", ["osaAsa2014"]);
  }
  const respiratory = has("copd") || has("home_o2") || has("restrictive") || has("obesity_hypoventilation");
  if (respiratory && regionalPossible) {
    patient.push({ level: "medium", refs: ["copdRegional2015"], text: "BPCO : ALR associée à moins de pneumonies, de ventilation prolongée et de réintubations non prévues (étude observationnelle appariée) — la préférer quand elle convient." });
  }
  if (respiratory && SHOULDER.test(name)) {
    caution("regional", "bloc interscalénique : parésie phrénique quasi constante — bloc suprascapulaire (± axillaire) chez l'insuffisant respiratoire", ["phrenic2017"]);
    patient.push({ level: "high", refs: ["phrenic2017"], text: "Insuffisance respiratoire et épaule : éviter le bloc interscalénique (parésie phrénique) ; bloc suprascapulaire (± nerf axillaire)." });
  }
  if ((p.bmi !== undefined && p.bmi >= 40) || has("obesity_hypoventilation")) {
    patient.push({ level: "medium", refs: ["obesity2015"], text: "Obésité morbide : ALR quand elle convient ; si AG, position proclive, préoxygénation avec PEP, vidéolaryngoscope prêt, curarisation monitorée." });
  }
  if (has("malignant_hyperthermia")) {
    patient.push({ level: "high", refs: ["mh2021"], text: "Hyperthermie maligne : ni halogénés ni succinylcholine (AIVOC propofol ou ALR) ; machine préparée (filtres à charbon actif), dantrolène disponible." });
  }
  if ((p.apfel !== undefined && p.apfel >= 3) || has("ponv")) {
    patient.push({ level: "info", refs: ["ponv2025"], text: `Risque élevé de NVPO${p.apfel !== undefined ? ` (Apfel ${p.apfel})` : ""} : ALR quand elle convient, sinon AIVOC propofol et prophylaxie multimodale.` });
  }
  if (p.age !== undefined && p.age >= 70) {
    patient.push({ level: "info", refs: ["delirium2023"], text: "Délirium postopératoire : monitorage de la profondeur d'anesthésie (EEG), dépistage cognitif et prévention non médicamenteuse." });
  }
  if (has("pregnancy") && !CAESAREAN.test(name)) {
    patient.push({ level: "medium", refs: ["pregnancy2019"], text: "Grossesse : avis obstétrical ; aucun agent anesthésique usuel n'est tératogène aux concentrations standard, quel que soit le terme." });
  }

  // --- Airway, under general anaesthesia ---
  let airway: TechniqueAdvice["airway"] = null;
  if (s && opt("general")) {
    const a = airwayChoice(s, protocol?.content, true);
    const why = [...a.why];
    const refs: GuidelineId[] = [];
    let rsi = a.rsi;
    let device = a.device;
    const glp1 = p.treatments.some((t) => treatmentMatches(t, "A10BJ"));
    if (glp1) { why.push("agoniste GLP-1 : vidange gastrique ralentie (échographie gastrique si doute)"); refs.push("glp1_2024"); }
    if (p.emergency || has("gastroparesis")) { rsi = true; why.push(p.emergency ? "urgence (estomac plein)" : "gastroparésie"); }
    if (rsi && !why.some((w) => /sequence rapide/.test(fold(w)))) why.unshift("séquence rapide");
    if (rsi) { device = "ett"; refs.push("nap4"); }
    if (p.difficultAirway) { why.push("intubation difficile prévue : vidéolaryngoscope et masque laryngé de 2e génération prêts, plan B et C annoncés"); refs.push("airwayAsa2022", "das2015"); }
    if (device !== "none") airway = { device: DEVICES[device] ?? device, rsi, why, refs: [...new Set(refs)] };
  }

  return {
    options,
    airway,
    prospect: pr ? { title: pr.title, year: pr.year, pmid: pr.pmid, regional: pr.regional } : null,
    evidence,
    patient,
  };
}

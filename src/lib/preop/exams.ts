// Preoperative tests suggested from the patient and the procedure — a
// built-in starting point, displayed with its source so it can be checked:
// - KCE Report 280 (2016), the Belgian guideline on routine preoperative
//   tests for planned non-cardiothoracic surgery in adults (≥ 18 years), by
//   surgery grade × ASA class and the risk factors of the revised cardiac
//   risk index; it adapts NICE NG45 to Belgium;
// - NICE NG45 (2016) for what the KCE does not cover (under 18, cardiac or
//   thoracic surgery, emergencies);
// - ESC 2022 guidelines on non-cardiac surgery (ECG, biomarkers,
//   echocardiography, haemoglobin).
// Your own rules (action "exam") are shown next to these, and a rule of a
// higher level (Belgian institution or society) is what you should follow.

import { anyOf, has, type Conditions, type Substances } from "./history";
import type { ConsultationState } from "./dossier";
import type { PatientTreatment } from "./rules/types";
import { treatmentMatches } from "./medications";
import { fold } from "./catalog";
import { lowBloodLoss, type SurgeryGrade } from "./surgeries";

export type ExamCode =
  | "fbc"
  | "renal"
  | "haemostasis"
  | "ecg"
  | "hba1c"
  | "pregnancy"
  | "troponin"
  | "bnp"
  | "echo"
  | "lung"
  | "group"
  | "iron"
  | "stress"
  | "coronary"
  | "carotid"
  | "tavi_ct"
  | "dental"
  | "staph"
  | "pft"
  | "cpet"
  | "vq"
  | "abg"
  | "device"
  | "sleep"
  | "albumin"
  | "micronutrients"
  | "larynx"
  | "urine";
export type ExamStrength = "recommended" | "consider";

export const EXAM_LABELS: Record<ExamCode, string> = {
  fbc: "Hémogramme",
  renal: "Créatinine, ionogramme (fonction rénale)",
  haemostasis: "Bilan d'hémostase (TP/INR, TCA)",
  ecg: "ECG",
  hba1c: "HbA1c",
  pregnancy: "Test de grossesse",
  troponin: "Troponine hs (avant, puis J1 et J2)",
  bnp: "BNP / NT-proBNP",
  echo: "Échocardiographie",
  lung: "EFR / gazométrie ou avis",
  group: "Groupe sanguin et RAI",
  iron: "Bilan martial (ferritine, saturation de la transferrine, CRP)",
  stress: "Imagerie de stress (échographie de stress, scintigraphie ou IRM de perfusion)",
  coronary: "Coronarographie (ou coroscanner si probabilité faible)",
  carotid: "Écho-doppler des troncs supra-aortiques",
  tavi_ct: "Angioscanner (anneau aortique, axes ilio-fémoraux)",
  dental: "Bilan dentaire (± panoramique) et soins des foyers infectieux",
  staph: "Dépistage du portage nasal de S. aureus (± décolonisation)",
  pft: "EFR : spirométrie et DLCO",
  cpet: "Épreuve d'effort cardio-respiratoire (VO₂max)",
  vq: "Scintigraphie de perfusion pulmonaire (fonction séparée)",
  abg: "Gazométrie artérielle",
  device: "Contrôle du stimulateur ou du défibrillateur",
  sleep: "Polygraphie ou polysomnographie",
  albumin: "Albumine et évaluation nutritionnelle",
  micronutrients: "Fer, B12, folates, vitamine D (bilan bariatrique)",
  larynx: "Laryngoscopie (mobilité des cordes vocales)",
  urine: "Culture urinaire",
};

export interface ExamSource {
  label: string;
  /** Short reference shown on the badge. */
  short: string;
  level: "be" | "eu" | "int" | "book";
}

export const KCE_280: ExamSource = { label: "KCE Report 280 (2016), examens préopératoires de routine avant chirurgie non cardio-thoracique planifiée (adulte)", short: "KCE 2016", level: "be" };

export const NICE_NG45: ExamSource = { label: "NICE NG45 (2016), tests préopératoires en chirurgie programmée", short: "NICE 2016", level: "int" };
export const ESC_2022: ExamSource = { label: "ESC 2022, évaluation cardiovasculaire en chirurgie non cardiaque", short: "ESC 2022", level: "eu" };
export const ESAIC_2018: ExamSource = { label: "ESAIC 2018, évaluation préopératoire de l'adulte en chirurgie non cardiaque (De Hert et al., Eur J Anaesthesiol)", short: "ESAIC 2018", level: "eu" };
export const ESC_VHD_2021: ExamSource = { label: "ESC/EACTS 2021, prise en charge des valvulopathies (Vahanian et al., Eur Heart J)", short: "ESC/EACTS 2021", level: "eu" };
export const ESC_REVASC_2018: ExamSource = { label: "ESC/EACTS 2018, revascularisation myocardique (Neumann et al., Eur Heart J)", short: "ESC/EACTS 2018", level: "eu" };
export const ESC_IE_2023: ExamSource = { label: "ESC 2023, endocardite infectieuse (Delgado et al., Eur Heart J)", short: "ESC 2023 EI", level: "eu" };
export const ERS_ESTS_2009: ExamSource = { label: "ERS/ESTS 2009, aptitude à la résection pulmonaire (Brunelli et al., Eur Respir J)", short: "ERS/ESTS 2009", level: "eu" };
export const ESPEN_2017: ExamSource = { label: "ESPEN 2017, nutrition clinique en chirurgie (Weimann et al., Clin Nutr)", short: "ESPEN 2017", level: "eu" };
export const MUNOZ_2017: ExamSource = { label: "Consensus international 2017, anémie et carence martiale périopératoires (Muñoz et al., Anaesthesia)", short: "PBM 2017", level: "int" };
export const WHO_SSI_2016: ExamSource = { label: "OMS 2016, prévention de l'infection du site opératoire", short: "OMS 2016", level: "int" };
export const HRS_ASA_2011: ExamSource = { label: "HRS/ASA 2011, dispositifs cardiaques implantables en périopératoire (Crossley et al., Heart Rhythm)", short: "HRS/ASA 2011", level: "int" };
export const SASM_2016: ExamSource = { label: "SASM 2016, dépistage et évaluation du SAOS avant chirurgie (Chung et al., Anesth Analg)", short: "SASM 2016", level: "int" };
export const ASMBS_2019: ExamSource = { label: "AACE/TOS/ASMBS/OMA/ASA 2019, prise en charge périopératoire de la chirurgie bariatrique (Mechanick et al.)", short: "ASMBS 2019", level: "int" };
export const AAOHNS_2013: ExamSource = { label: "AAO-HNS 2013, voix et chirurgie thyroïdienne (Chandrasekhar et al., Otolaryngol Head Neck Surg)", short: "AAO-HNS 2013", level: "int" };
export const MANUAL_2020: ExamSource = { label: "Manuel pratique d'anesthésie, 4e éd. 2020, chapitre 15 (tableau 15.1) — ouvrage de référence", short: "Manuel 2020", level: "book" };
export const MANUAL_2020_POSITION: ExamSource = { label: "Manuel pratique d'anesthésie, 4e éd. 2020, chapitre 19 (position assise) — ouvrage de référence", short: "Manuel 2020", level: "book" };
export const MANUAL_2020_NEURO: ExamSource = { label: "Manuel pratique d'anesthésie, 4e éd. 2020, chapitre 29 (maladies neuromusculaires) — ouvrage de référence", short: "Manuel 2020", level: "book" };
export const MANUAL_2020_SPECIALTIES: ExamSource = { label: "Manuel pratique d'anesthésie, 4e éd. 2020, chapitres 36 à 49 (obstétrique, pédiatrie, orthopédie, urgences, oncologie, réanimation) — ouvrage de référence", short: "Manuel 2020", level: "book" };

/**
 * Work-up usual for a family of procedures, each item tied to the guideline
 * it comes from. A procedure of the catalogue points to one profile
 * (Paramètres › Interventions), editable.
 */
export type SurgeryExamProfile =
  | "cardiac_cpb"
  | "cardiac_valve"
  | "tavi"
  | "lung_resection"
  | "pneumonectomy"
  | "major_vascular"
  | "bariatric"
  | "major_digestive"
  | "hepatobiliary"
  | "neurosurgery"
  | "arthroplasty"
  | "thyroid"
  | "obstetric";

interface ProfileItem {
  code: ExamCode;
  strength: ExamStrength;
  text: string;
  source: ExamSource;
}

const CORONARY_BEFORE_VALVE: ProfileItem = {
  code: "coronary",
  strength: "recommended",
  text: "avant chirurgie valvulaire : antécédent coronarien, suspicion d'ischémie, dysfonction VG, homme > 40 ans, femme ménopausée ou ≥ 1 facteur de risque (coroscanner si probabilité faible)",
  source: ESC_VHD_2021,
};
const DENTAL_BEFORE_VALVE: ProfileItem = { code: "dental", strength: "recommended", text: "avant implantation d'une prothèse valvulaire : foyers dentaires éradiqués au moins 2 semaines avant, sauf urgence", source: ESC_IE_2023 };
const STAPH_CARDIAC: ProfileItem = { code: "staph", strength: "recommended", text: "chirurgie cardiaque ou valve percutanée programmée : dépister le portage nasal de S. aureus et traiter les porteurs", source: ESC_IE_2023 };
const GROUP_BLEEDING: ProfileItem = { code: "group", strength: "recommended", text: "intervention potentiellement hémorragique", source: MANUAL_2020 };

export const SURGERY_EXAM_PROFILES: Record<SurgeryExamProfile, { label: string; items: ProfileItem[] }> = {
  cardiac_cpb: {
    label: "Chirurgie cardiaque sous CEC (pontages)",
    items: [
      { code: "echo", strength: "recommended", text: "fonction ventriculaire et valves avant chirurgie cardiaque", source: ESC_REVASC_2018 },
      { code: "coronary", strength: "recommended", text: "anatomie coronaire (bilan du pontage)", source: ESC_REVASC_2018 },
      { code: "carotid", strength: "recommended", text: "avant pontage : recommandé si AVC/AIT ou souffle carotidien ; à envisager si atteinte pluritronculaire, artériopathie ou âge > 70 ans", source: ESC_REVASC_2018 },
      STAPH_CARDIAC,
      GROUP_BLEEDING,
      { code: "haemostasis", strength: "recommended", text: "chirurgie sous CEC (héparinisation, risque hémorragique)", source: MANUAL_2020 },
    ],
  },
  cardiac_valve: {
    label: "Chirurgie valvulaire",
    items: [
      { code: "echo", strength: "recommended", text: "sévérité et mécanisme de la valvulopathie, fonction VG, pressions pulmonaires", source: ESC_VHD_2021 },
      CORONARY_BEFORE_VALVE,
      DENTAL_BEFORE_VALVE,
      STAPH_CARDIAC,
      GROUP_BLEEDING,
      { code: "haemostasis", strength: "recommended", text: "chirurgie sous CEC (héparinisation, risque hémorragique)", source: MANUAL_2020 },
    ],
  },
  tavi: {
    label: "TAVI et valves percutanées",
    items: [
      { code: "echo", strength: "recommended", text: "sévérité de la sténose, fonction VG", source: ESC_VHD_2021 },
      { code: "tavi_ct", strength: "recommended", text: "angioscanner : taille de l'anneau, voies d'abord (examen de référence avant TAVI)", source: ESC_VHD_2021 },
      { ...CORONARY_BEFORE_VALVE, text: "évaluation coronaire avant TAVI (coronarographie ou coroscanner)" },
      DENTAL_BEFORE_VALVE,
      STAPH_CARDIAC,
    ],
  },
  lung_resection: {
    label: "Résection pulmonaire",
    items: [
      { code: "pft", strength: "recommended", text: "VEMS et DLCO chez tous les candidats à une résection pulmonaire (valeurs postopératoires prédites)", source: ERS_ESTS_2009 },
      { code: "cpet", strength: "consider", text: "si VEMS ou DLCO < 80 % de la théorique : épreuve d'effort avec VO₂max", source: ERS_ESTS_2009 },
      { code: "ecg", strength: "recommended", text: "évaluation cardiologique préalable à toute résection pulmonaire", source: ERS_ESTS_2009 },
    ],
  },
  pneumonectomy: {
    label: "Pneumonectomie",
    items: [
      { code: "pft", strength: "recommended", text: "VEMS et DLCO chez tous les candidats à une résection pulmonaire (valeurs postopératoires prédites)", source: ERS_ESTS_2009 },
      { code: "cpet", strength: "consider", text: "si VEMS ou DLCO < 80 % de la théorique : épreuve d'effort avec VO₂max", source: ERS_ESTS_2009 },
      { code: "vq", strength: "consider", text: "pneumonectomie : scintigraphie de perfusion pour estimer la fonction postopératoire", source: ERS_ESTS_2009 },
      { code: "ecg", strength: "recommended", text: "évaluation cardiologique préalable à toute résection pulmonaire", source: ERS_ESTS_2009 },
      { code: "echo", strength: "consider", text: "pneumonectomie : pressions pulmonaires, fonction ventriculaire droite", source: ERS_ESTS_2009 },
    ],
  },
  major_vascular: {
    label: "Chirurgie aortique ou vasculaire majeure",
    items: [
      GROUP_BLEEDING,
      { code: "renal", strength: "recommended", text: "fonction rénale avant chirurgie aortique ou produit de contraste", source: ESAIC_2018 },
    ],
  },
  bariatric: {
    label: "Chirurgie bariatrique",
    items: [
      { code: "micronutrients", strength: "recommended", text: "bilan nutritionnel et vitaminique avant chirurgie bariatrique", source: ASMBS_2019 },
      { code: "hba1c", strength: "recommended", text: "glycémie et HbA1c avant chirurgie bariatrique", source: ASMBS_2019 },
      // KCE 280: no routine polysomnography, even before bariatric surgery — screening (STOP-BANG) is enough.
    ],
  },
  major_digestive: {
    label: "Chirurgie digestive majeure ou carcinologique",
    items: [
      { code: "albumin", strength: "consider", text: "évaluation nutritionnelle avant chirurgie majeure (albumine pour le pronostic)", source: ESPEN_2017 },
      GROUP_BLEEDING,
    ],
  },
  hepatobiliary: {
    label: "Chirurgie hépatobiliaire et pancréatique",
    items: [
      { code: "haemostasis", strength: "recommended", text: "intervention hépatobiliaire", source: MANUAL_2020 },
      { code: "albumin", strength: "consider", text: "évaluation nutritionnelle avant chirurgie majeure (albumine pour le pronostic)", source: ESPEN_2017 },
      GROUP_BLEEDING,
    ],
  },
  neurosurgery: {
    label: "Neurochirurgie",
    items: [
      { code: "haemostasis", strength: "recommended", text: "intervention neurochirurgicale", source: MANUAL_2020 },
      GROUP_BLEEDING,
    ],
  },
  arthroplasty: {
    label: "Prothèse articulaire et orthopédie majeure",
    items: [
      { code: "fbc", strength: "recommended", text: "perte sanguine attendue > 500 mL : hémoglobine au moins 3–4 semaines avant pour corriger une anémie", source: MUNOZ_2017 },
      { code: "iron", strength: "consider", text: "si anémie ou perte sanguine attendue importante : rechercher une carence martiale et la traiter avant", source: MUNOZ_2017 },
      { code: "staph", strength: "consider", text: "chirurgie orthopédique : décolonisation des porteurs nasaux de S. aureus", source: WHO_SSI_2016 },
      { code: "urine", strength: "consider", text: "pose d'une prothèse articulaire : culture urinaire à envisager (pas d'analyse d'urine en routine)", source: KCE_280 },
      GROUP_BLEEDING,
    ],
  },
  thyroid: {
    label: "Chirurgie thyroïdienne ou parathyroïdienne",
    items: [{ code: "larynx", strength: "consider", text: "examen des cordes vocales si dysphonie, antécédent de chirurgie cervicale ou cancer avec extension extrathyroïdienne", source: AAOHNS_2013 }],
  },
  obstetric: {
    label: "Obstétrique (césarienne, hémorragie)",
    items: [
      { code: "fbc", strength: "recommended", text: "grossesse, intervention potentiellement hémorragique", source: MANUAL_2020 },
      { code: "group", strength: "recommended", text: "grossesse, intervention potentiellement hémorragique", source: MANUAL_2020 },
    ],
  },
};

export interface ExamReason {
  text: string;
  source: ExamSource;
  /** Strength of the recommendation in its source (KCE: « Élevé » = forte, « Faible » = faible). */
  grade?: "forte" | "faible";
  /** What this reason alone asks for. */
  strength?: ExamStrength;
  /** Screening of a population (ESC: risk factors, poor functional capacity) rather than a clinical indication. */
  routine?: boolean;
}

export interface ExamRecommendation {
  code: ExamCode;
  label: string;
  strength: ExamStrength;
  reasons: ExamReason[];
}

/** The KCE grid applied to the patient: the cell (surgery grade × ASA class) and what fills it. */
export interface KceSummary {
  /** Adult, planned, non-cardiothoracic surgery: the grid applies. */
  scope: boolean;
  grade?: SurgeryGrade;
  asa?: number;
  /** Risk factors of the revised cardiac risk index, as the KCE defines them. */
  riskFactors: string[];
  age65: boolean;
  /** Surgery grade unknown: the grid for each grade, to pick from. */
  byGrade?: Partial<Record<SurgeryGrade, KceItem[]>>;
}

export interface ExamResult {
  recommendations: ExamRecommendation[];
  /** What must be filled for the suggestion to be complete. */
  missing: string[];
  kce?: KceSummary;
  /** Tests the KCE does not recommend routinely (only on a clinical indication). */
  notRoutine?: string[];
}

// ---------------------------------------------------------------------------
// KCE Report 280 (2016): the grid of the poster « Examens préopératoires à effectuer en routine avant une chirurgie
// (non cardio-thoracique) planifiée » and the recommendations of the synthesis (280Bs), with their strength
// (« Proposez » = recommended, « Envisagez » = to consider; niveau de recommandation Élevé = forte, Faible = faible).
// ---------------------------------------------------------------------------

/** Tests of the KCE report: for these, the grid decides how strongly a routine test is asked. */
export const KCE_COVERED: ExamCode[] = ["ecg", "fbc", "renal", "haemostasis", "urine", "stress", "echo", "lung", "pft", "abg", "hba1c", "sleep", "cpet", "coronary"];

/** « Ne sont pas recommandés » en routine (poster), only on a clinical indication. */
export const KCE_NOT_ROUTINE = [
  "échocardiographie de repos",
  "épreuve d'effort cardio-respiratoire",
  "RX thorax",
  "polysomnographie",
  "EFR (avec gaz du sang)",
  "HbA1c (non diabétique)",
  "tests hépatiques",
  "angioscanner coronaire",
];

export interface KceInput {
  grade: SurgeryGrade;
  asa: number;
  /** Risk factors of the revised cardiac risk index (KCE definition). */
  riskFactors: string[];
  age?: number;
  /** Functional capacity < 4 METs. */
  poorMets?: boolean;
  /** Abnormal bleeding, spontaneous or after trauma or surgery. */
  bleedingHistory?: boolean;
  liverDisease?: boolean;
  /** Suspected renal impairment (age, diabetes, ACE inhibitor or ARB, diuretic, known disease…). */
  renalSuspicion?: boolean;
  urogenital?: boolean;
  prosthesis?: boolean;
  diabetic?: boolean;
}

export interface KceItem {
  code: ExamCode;
  strength: ExamStrength;
  text: string;
  grade: "forte" | "faible";
}

const GRADE_FR: Record<SurgeryGrade, string> = { minor: "mineure", intermediate: "intermédiaire", major: "majeure ou complexe" };
const ASA_FR = (asa: number) => ["I", "II", "III", "IV", "V"][asa - 1] ?? String(asa);
export const kceCell = (grade: SurgeryGrade, asa: number) => `chirurgie ${GRADE_FR[grade]}, ASA ${ASA_FR(asa)}`;

/** The KCE grid for one cell. */
export function kceGrid(i: KceInput): KceItem[] {
  const out: KceItem[] = [];
  const add = (code: ExamCode, strength: ExamStrength, text: string, grade: "forte" | "faible") => out.push({ code, strength, text, grade });
  const rf = i.riskFactors.join(", ");
  const minor = i.grade === "minor";
  // ECG de repos (2.2.1)
  if (i.riskFactors.length) add("ecg", minor ? "consider" : "recommended", `facteur de risque de l'indice cardiaque : ${rf}`, minor ? "faible" : "forte");
  else if (!minor && i.age !== undefined && i.age >= 65) add("ecg", "consider", "65 ans ou plus, sans facteur de risque de l'indice cardiaque", "faible");
  // Formule sanguine complète (2.2.2) : GR (Hb, Ht), GB et formule, plaquettes
  if (i.grade === "major") add("fbc", "recommended", "chirurgie majeure ou complexe", "forte");
  else if (i.grade === "intermediate" && i.asa >= 3) add("fbc", "consider", "ASA III-IV, surtout en cas d'affection cardiaque ou rénale aux symptômes non explorés récemment", "faible");
  // Fonction rénale (2.2.3) : créatinine, DFG, Na⁺, K⁺
  if (i.grade === "major" || (i.grade === "intermediate" && i.asa >= 3)) add("renal", "recommended", "créatinine, DFG, Na⁺, K⁺", "forte");
  else if (i.asa >= 3 && minor) add("renal", "consider", "si suspicion d'altération de la fonction rénale", "faible");
  else if (i.asa === 2 && i.renalSuspicion) add("renal", "consider", "suspicion d'altération de la fonction rénale (âge, diabète, IEC/sartan, diurétique…)", "faible");
  // Hémostase (2.2.4) : jamais en routine
  if (i.bleedingHistory) add("haemostasis", "consider", "antécédent de saignement anormal (spontané, après traumatisme ou chirurgie)", "faible");
  else if (i.liverDisease && !minor) add("haemostasis", "consider", "affection hépatique chronique", "faible");
  // Culture urinaire (2.2.5) : pas d'analyse d'urine en routine
  if (i.urogenital || i.prosthesis) add("urine", "consider", `${i.urogenital ? "chirurgie du système urogénital" : "pose d'une prothèse articulaire"} : culture urinaire (pas d'analyse d'urine en routine)`, "faible");
  // Imagerie cardiaque de stress non invasive (2.2.6) : jamais avant une chirurgie mineure
  if (!minor && i.riskFactors.length && i.poorMets) add("stress", "consider", `facteur de risque (${rf}) et capacité fonctionnelle < 4 METs, seulement si le résultat change la stratégie`, "faible");
  // HbA1c (2.3.6) : chez le diabétique, si pas de valeur des 3 derniers mois ; jamais chez le non-diabétique
  if (i.diabetic) add("hba1c", "consider", "diabète : si pas d'HbA1c dans les 3 derniers mois", "faible");
  return out;
}

export interface ExamInput {
  consultation: ConsultationState;
  /** Chosen or suggested ASA class. */
  asa: number | null;
  /** METs from DASI when the questionnaire is complete. */
  mets?: number;
  /** Work-up profile of the planned procedure (catalogue), with its name for the reasons. */
  surgeryProfile?: SurgeryExamProfile;
  /** STOP-BANG score when complete. */
  stopBang?: number;
  /** Creatinine clearance (Cockcroft), mL/min: < 60 is a risk factor of the KCE grid. */
  crcl?: number;
  /** A positive bleeding history (HEMSTOP answered « yes »). */
  bleedingHistory?: boolean;
}

const isAnticoagulated = (t: PatientTreatment[]) => t.some((x) => treatmentMatches(x, "B01AA") || treatmentMatches(x, "B01AF") || treatmentMatches(x, "B01AE"));

/** Known cardiovascular disease (ESC 2022). */
function cardiovascularDisease(c: Conditions): boolean | undefined {
  return anyOf(c, ["coronary", "heart_failure", "stroke", "pad", "valve", "arrhythmia"]);
}

/** Cardiovascular risk factors (ESC 2022): hypertension, dyslipidaemia, diabetes, smoking, CKD. */
function riskFactors(c: Conditions, s: Substances): boolean | undefined {
  if (s.tobacco === "current") return true;
  return anyOf(c, ["hypertension", "dyslipidemia", "diabetes_oral", "diabetes_insulin", "ckd", "dialysis"]);
}

export function recommendExams({ consultation: c, asa, mets, surgeryProfile, stopBang, crcl, bleedingHistory }: ExamInput): ExamResult {
  const recs = new Map<ExamCode, ExamRecommendation>();
  const missing: string[] = [];
  const add = (code: ExamCode, strength: ExamStrength, text: string, source: ExamSource, extra: { grade?: "forte" | "faible"; routine?: boolean } = {}) => {
    const reason: ExamReason = { text, source, strength, ...extra };
    const r = recs.get(code);
    if (!r) recs.set(code, { code, label: EXAM_LABELS[code], strength, reasons: [reason] });
    else {
      // The same reason from the same source, said again (profile + bleeding risk), adds nothing.
      if (r.reasons.some((x) => x.source === source && (x.text.includes(text) || text.includes(x.text)))) return;
      r.reasons.push(reason);
      if (strength === "recommended") r.strength = "recommended";
    }
  };

  const grade = c.surgery.kce;
  const risk = c.surgery.cardiacRisk;
  const age = c.patient.age;
  const cond = c.conditions;
  const diabetic = anyOf(cond, ["diabetes_oral", "diabetes_insulin"]);
  const cvd = cardiovascularDisease(cond);
  const rf = riskFactors(cond, c.substances);
  const renalDisease = anyOf(cond, ["ckd", "dialysis"]);
  const respiratory = anyOf(cond, ["copd", "asthma", "home_o2", "osa"]);
  // "At risk of acute kidney injury" (NICE): CKD, diabetes, heart failure, age ≥ 65, nephrotoxic drugs…
  const akiRisk =
    renalDisease === true || diabetic === true || has(cond, "heart_failure") === true || (age !== undefined && age >= 65) || c.treatments.some((t) => treatmentMatches(t, "C09") || treatmentMatches(t, "C03"));
  const high = asa !== null && asa >= 3;

  if (!grade) missing.push("Grade de la chirurgie (mineure, intermédiaire, majeure)");
  if (!risk) missing.push("Risque cardiaque de la chirurgie (ESC)");
  if (asa === null) missing.push("Classe ASA");

  // --- KCE 280 (Belgium): adult, planned, non-cardiothoracic surgery ----------------
  const kceScope = (age === undefined || age >= 18) && !c.surgery.emergency && c.surgery.category !== "F" && c.surgery.category !== "G";
  // Risk factors of the revised cardiac risk index, as the KCE defines them.
  const kceRiskFactors = [
    has(cond, "coronary") && "cardiopathie ischémique",
    has(cond, "heart_failure") && "insuffisance cardiaque",
    has(cond, "stroke") && "AVC ou AIT",
    (renalDisease || (c.patient.creatinineMgDl !== undefined && c.patient.creatinineMgDl > 2) || (crcl !== undefined && crcl < 60)) && "insuffisance rénale",
    has(cond, "diabetes_insulin") && "diabète sous insuline",
  ].filter((x): x is string => !!x);
  const kceInput = (g: SurgeryGrade, a: number): KceInput => ({
    grade: g,
    asa: a,
    riskFactors: kceRiskFactors,
    age,
    poorMets: mets !== undefined && mets < 4,
    bleedingHistory: !!bleedingHistory || has(cond, "bleeding_disorder") === true,
    liverDisease: has(cond, "cirrhosis") === true || has(cond, "viral_hepatitis") === true,
    renalSuspicion: renalDisease === true || akiRisk,
    urogenital: c.surgery.category === "J2",
    prosthesis: surgeryProfile === "arthroplasty",
    diabetic: diabetic === true,
  });
  let kce: KceSummary | undefined;
  if (kceScope) {
    kce = { scope: true, grade: grade || undefined, asa: asa ?? undefined, riskFactors: kceRiskFactors, age65: age !== undefined && age >= 65 };
    if (grade && asa !== null) {
      for (const it of kceGrid(kceInput(grade, asa))) add(it.code, it.strength, `${kceCell(grade, asa)} : ${it.text}`, KCE_280, { grade: it.grade });
    } else if (asa !== null) {
      kce.byGrade = { minor: kceGrid(kceInput("minor", asa)), intermediate: kceGrid(kceInput("intermediate", asa)), major: kceGrid(kceInput("major", asa)) };
    }
  }

  // --- NICE NG45: what the KCE grid does not cover (under 18, cardiothoracic, emergency) ---
  if (!kceScope && grade && asa !== null) {
    const g = grade === "minor" ? "mineure" : grade === "intermediate" ? "intermédiaire" : "majeure";
    const ctx = `chirurgie ${g}, ASA ${["I", "II", "III", "IV", "V"][asa - 1] ?? asa}`;
    if (grade === "minor") {
      if (high) {
        add("ecg", "consider", `${ctx} : si pas d'ECG dans les 12 derniers mois`, NICE_NG45);
        if (akiRisk) add("renal", "consider", `${ctx}, risque d'insuffisance rénale aiguë`, NICE_NG45);
      }
    } else if (grade === "intermediate") {
      if (high) {
        add("ecg", "recommended", ctx, NICE_NG45);
        add("renal", "recommended", ctx, NICE_NG45);
        if (cvd || renalDisease) add("fbc", "consider", `${ctx}, maladie cardiovasculaire ou rénale`, NICE_NG45);
        if (respiratory) add("lung", "consider", `${ctx}, pathologie respiratoire : avis d'un anesthésiste senior`, NICE_NG45);
      } else {
        if (asa === 2 && (cvd || renalDisease || diabetic)) add("ecg", "consider", `${ctx}, comorbidité cardiovasculaire, rénale ou diabète`, NICE_NG45);
        if (akiRisk) add("renal", "consider", `${ctx}, risque d'insuffisance rénale aiguë`, NICE_NG45);
      }
    } else {
      add("fbc", "recommended", ctx, NICE_NG45);
      if (asa >= 2) {
        add("renal", "recommended", ctx, NICE_NG45);
        add("ecg", "recommended", ctx, NICE_NG45);
      } else {
        if (akiRisk) add("renal", "consider", `${ctx}, risque d'insuffisance rénale aiguë`, NICE_NG45);
        if (age !== undefined && age > 65) add("ecg", "consider", `${ctx}, plus de 65 ans sans ECG dans les 12 derniers mois`, NICE_NG45);
      }
      if (high && respiratory) add("lung", "consider", `${ctx}, pathologie respiratoire : avis d'un anesthésiste senior`, NICE_NG45);
    }
    if (grade !== "minor" && high && (has(cond, "cirrhosis") || has(cond, "bleeding_disorder"))) add("haemostasis", "consider", `${ctx}, hépatopathie ou trouble de l'hémostase`, NICE_NG45);
  }
  if (has(cond, "bleeding_disorder")) add("haemostasis", "consider", "trouble de l'hémostase connu", KCE_280);
  if (isAnticoagulated(c.treatments)) add("haemostasis", "consider", "patient anticoagulé : vérifier l'effet du traitement selon la molécule et la gestion prévue", KCE_280);
  if (diabetic && !kceScope) add("hba1c", "consider", "diabète, si pas d'HbA1c dans les 3 derniers mois (jamais chez le non-diabétique)", KCE_280, { grade: "faible" });
  if (c.patient.sex === "F" && age !== undefined && age >= 12 && age <= 55 && has(cond, "pregnancy") !== true) add("pregnancy", "consider", "femme en âge de procréer : proposer, avec son accord", NICE_NG45);

  // --- ESC 2022 (non-cardiac surgery only: cardiac surgery has its own work-up, below) ---
  const nonCardiac = c.surgery.category !== "F";
  if (nonCardiac && (risk === "intermediate" || risk === "high")) {
    const r = risk === "high" ? "chirurgie à haut risque" : "chirurgie à risque intermédiaire";
    if (cvd || rf) add("ecg", "recommended", `${r}, ${cvd ? "maladie cardiovasculaire" : "facteurs de risque cardiovasculaire"}`, ESC_2022, { routine: !cvd });
    const targeted = cvd || rf || (age !== undefined && age >= 65);
    if (targeted) {
      const who = cvd ? "maladie cardiovasculaire" : rf ? "facteurs de risque" : "65 ans ou plus";
      add("troponin", "recommended", `${r}, ${who}`, ESC_2022);
      add("bnp", "consider", `${r}, ${who}`, ESC_2022);
    }
    add("fbc", "recommended", `${r} : dosage de l'hémoglobine`, ESC_2022, { routine: true });
  }
  if (nonCardiac && risk === "high") {
    const poor = mets !== undefined && mets < 4;
    if (poor || has(cond, "murmur")) add("echo", "recommended", `chirurgie à haut risque${poor ? ", capacité fonctionnelle < 4 METs" : ""}${has(cond, "murmur") ? ", souffle" : ""}`, ESC_2022, { routine: !has(cond, "murmur") });
  }
  if (has(cond, "murmur") && (has(cond, "heart_failure") || risk !== "low")) add("echo", "consider", "souffle non exploré", ESC_2022);
  if (nonCardiac && risk === "high" && mets !== undefined && mets < 4 && (cvd || rf))
    add("stress", "recommended", "chirurgie à haut risque programmée, capacité fonctionnelle < 4 METs et risque clinique élevé", ESC_2022, { routine: true });
  if (nonCardiac && risk && risk !== "low" && (has(cond, "valve") || has(cond, "aortic_stenosis")))
    add("echo", "recommended", "valvulopathie connue ou suspectée avant chirurgie programmée à risque intermédiaire ou élevé", ESC_2022);
  if (has(cond, "heart_failure") && risk && risk !== "low") add("echo", "consider", "insuffisance cardiaque : fonction VG avant chirurgie à risque intermédiaire ou élevé, sans échographie récente", ESC_2022);
  // Sitting position (not the semi-seated beach chair): paradoxical air embolism through a patent foramen ovale.
  const position = fold(c.surgery.position ?? "");
  if (/(?<!semi-)assis/.test(position) || /position assise/.test(fold(c.surgery.name)))
    add("echo", /\bou\b|selon/.test(position) ? "consider" : "recommended", "position assise prévue : recherche d'un foramen ovale perméable (épreuve de contraste), risque d'embolie gazeuse paradoxale", MANUAL_2020_POSITION);
  if (has(cond, "pulmonary_hypertension")) add("echo", "recommended", "hypertension pulmonaire : pressions pulmonaires et fonction VD récentes ; avis du centre de référence", ESC_2022);

  // --- The procedure's own work-up (catalogue profile) ------------------------------
  if (surgeryProfile) {
    const profile = SURGERY_EXAM_PROFILES[surgeryProfile];
    for (const item of profile?.items ?? []) add(item.code, item.strength, `${profile.label} — ${item.text}`, item.source);
  }
  if (c.surgery.bleedingRisk === "high" && !lowBloodLoss(c.surgery.name)) {
    add("group", "recommended", "intervention potentiellement hémorragique", MANUAL_2020);
    add("fbc", "recommended", "risque hémorragique important", ESAIC_2018);
    if (!c.surgery.emergency) add("iron", "consider", "perte sanguine attendue importante : carence martiale à traiter avant", MUNOZ_2017);
  }

  // --- The patient's own conditions ----------------------------------------------------
  if (has(cond, "pacemaker")) add("device", "recommended", "stimulateur ou DAI : dernier contrôle (< 12 mois stimulateur, < 6 mois DAI), dépendance, conduite peropératoire (aimant, désactivation)", HRS_ASA_2011);
  if (has(cond, "anemia")) add("iron", "consider", "anémie : en rechercher la cause (carence martiale) et la traiter avant une chirurgie programmée", MUNOZ_2017);
  if (renalDisease) add("renal", "recommended", "insuffisance rénale : Na⁺, K⁺, créatinine", MANUAL_2020);
  if (c.treatments.some((t) => treatmentMatches(t, "C03"))) add("renal", "recommended", "traitement diurétique : Na⁺, K⁺, créatinine", MANUAL_2020);
  if (c.treatments.some((t) => treatmentMatches(t, "H02AB"))) add("renal", "consider", "corticothérapie : glycémie, Na⁺, K⁺", MANUAL_2020);
  if (has(cond, "cirrhosis")) {
    add("haemostasis", "recommended", "cirrhose", MANUAL_2020);
    add("fbc", "recommended", "cirrhose (plaquettes)", MANUAL_2020);
  }
  if (anyOf(cond, ["chemotherapy", "cancer", "sickle_cell"]) === true) add("fbc", "recommended", "néoplasie, chimiothérapie ou hémoglobinopathie", MANUAL_2020);
  if (has(cond, "malnutrition")) add("albumin", "recommended", "dénutrition : évaluation et prise en charge nutritionnelles avant chirurgie majeure", ESPEN_2017);
  if (has(cond, "bariatric_history")) add("micronutrients", "consider", "antécédent de chirurgie bariatrique : carences (fer, B12, folates, vitamine D)", ASMBS_2019);
  if (has(cond, "copd") && ((c.patient.spo2 !== undefined && c.patient.spo2 < 92) || has(cond, "home_o2"))) add("abg", "consider", "BPCO sévère ou hypoxémie", MANUAL_2020);
  if (anyOf(cond, ["myotonic_dystrophy", "duchenne"]) === true) {
    add("ecg", "recommended", "dystrophie myotonique ou myopathie de Duchenne : troubles conductifs, cardiomyopathie", MANUAL_2020_NEURO);
    add("echo", "consider", "dystrophie myotonique ou myopathie de Duchenne : cardiomyopathie", MANUAL_2020_NEURO);
    add("pft", "consider", "myopathie : syndrome restrictif", MANUAL_2020_NEURO);
  }
  if (has(cond, "myasthenia") && c.surgery.incision && c.surgery.incision !== "peripheral") add("pft", "consider", "myasthénie et chirurgie thoracique ou abdominale haute : capacité vitale (ventilation postopératoire si < 40 ml/kg)", MANUAL_2020_NEURO);
  if (has(cond, "preeclampsia")) {
    add("fbc", "recommended", "prééclampsie : plaquettes (HELLP), à contrôler avant toute ALR", MANUAL_2020_SPECIALTIES);
    add("haemostasis", "recommended", "prééclampsie : TP, TCA et fibrinogène avant toute ALR", MANUAL_2020_SPECIALTIES);
    add("renal", "recommended", "prééclampsie : fonction rénale, acide urique, tests hépatiques", MANUAL_2020_SPECIALTIES);
  }
  const surgeryName = fold(c.surgery.name);
  if (/col du femur|col femoral|fracture.*(hanche|femur)|pertrochanter|sous-trochanter|hemiarthroplast|prothese intermediaire|osteosynthese de la hanche|\bpih\b/.test(surgeryName)) {
    add("group", "recommended", "fracture du fémur proximal : deux concentrés érythrocytaires disponibles", MANUAL_2020_SPECIALTIES);
    add("fbc", "recommended", "fracture du fémur proximal : anémie (pertes de 500 à 1 000 ml)", MANUAL_2020_SPECIALTIES);
  }
  if (/scoliose/.test(surgeryName)) {
    add("pft", "consider", "scoliose : syndrome restrictif (complications pulmonaires si courbure > 60°)", MANUAL_2020_SPECIALTIES);
    add("echo", "consider", "scoliose : hypertension pulmonaire ou cardiomyopathie (myopathie associée)", MANUAL_2020_SPECIALTIES);
    add("group", "recommended", "correction de scoliose : pertes sanguines importantes", MANUAL_2020_SPECIALTIES);
  }
  if (has(cond, "osteogenesis_imperfecta")) add("haemostasis", "consider", "ostéogenèse imparfaite : fonction plaquettaire souvent diminuée", MANUAL_2020_SPECIALTIES);
  if (has(cond, "mediastinal_mass")) {
    add("echo", "recommended", "masse médiastinale : compression du cœur ou des gros vaisseaux (avec scanner thoracique)", MANUAL_2020_SPECIALTIES);
    add("pft", "consider", "masse médiastinale : EFR (compression trachéobronchique), avec scanner thoracique", MANUAL_2020_SPECIALTIES);
  }
  const onAtc = (prefix: string) => c.treatments.some((t) => t.atc.startsWith(prefix));
  if (onAtc("L01DB") || onAtc("L01XC03") || onAtc("L01FD01") || cond.chemotherapy?.details?.anthracycline === "yes") {
    add("echo", "recommended", "anthracycline ou trastuzumab : fonction ventriculaire gauche", MANUAL_2020_SPECIALTIES);
    add("ecg", "recommended", "anthracycline : QT, troubles de conduction", MANUAL_2020_SPECIALTIES);
  }
  if (onAtc("L01DC01") || cond.chemotherapy?.details?.bleomycin === "yes") add("pft", "consider", "bléomycine : fibrose pulmonaire (DLCO)", MANUAL_2020_SPECIALTIES);
  if (has(cond, "chemotherapy")) add("fbc", "recommended", "chimiothérapie récente : aplasie (neutropénie, thrombopénie) vers J7 d'une cure", MANUAL_2020_SPECIALTIES);
  if (has(cond, "septic_shock")) {
    add("abg", "recommended", "sepsis : lactates (toutes les 1–2 h si choc), pH", MANUAL_2020_SPECIALTIES);
    add("fbc", "recommended", "sepsis : hémogramme (score SOFA : plaquettes)", MANUAL_2020_SPECIALTIES);
    add("haemostasis", "recommended", "sepsis : coagulopathie, CIVD", MANUAL_2020_SPECIALTIES);
    add("renal", "recommended", "sepsis : créatinine, ionogramme (score SOFA)", MANUAL_2020_SPECIALTIES);
  }
  if (has(cond, "major_trauma") || has(cond, "burns")) {
    add("group", "recommended", has(cond, "burns") ? "brûlé : excisions hémorragiques" : "polytraumatisé : transfusion probable", MANUAL_2020_SPECIALTIES);
    add("haemostasis", "recommended", has(cond, "burns") ? "brûlé : coagulopathie de consommation" : "polytraumatisé : coagulopathie (fibrinogène, TP ; ROTEM si disponible)", MANUAL_2020_SPECIALTIES);
    add("abg", "recommended", "gazométrie : lactates, pH" + (has(cond, "burns") ? ", HbCO si inhalation" : ""), MANUAL_2020_SPECIALTIES);
  }
  if (has(cond, "osa") !== true && stopBang !== undefined && stopBang >= 5)
    add("sleep", "consider", `STOP-BANG ${stopBang} : SAOS probable non diagnostiqué — précautions comme pour un SAOS ; examen du sommeil à organiser, pas forcément avant l'intervention (KCE 280 : pas de polysomnographie en routine, même en bariatrique)`, SASM_2016);

  const order: ExamCode[] = [
    "ecg",
    "fbc",
    "group",
    "renal",
    "haemostasis",
    "hba1c",
    "iron",
    "troponin",
    "bnp",
    "echo",
    "stress",
    "coronary",
    "carotid",
    "tavi_ct",
    "device",
    "pft",
    "cpet",
    "vq",
    "abg",
    "lung",
    "sleep",
    "albumin",
    "micronutrients",
    "larynx",
    "dental",
    "staph",
    "urine",
    "pregnancy",
  ];
  // KCE first: within its scope, a routine test is asked as strongly as the Belgian grid asks it. Screening reasons of
  // other sources (ESC: risk factors, poor functional capacity) are kept as information without raising it; clinical
  // indications (known disease, the procedure's own work-up, a treatment) still count.
  if (kceScope) {
    for (const r of recs.values()) {
      if (!KCE_COVERED.includes(r.code)) continue;
      const counted = r.reasons.filter((x) => x.source === KCE_280 || !x.routine);
      r.strength = counted.some((x) => (x.strength ?? r.strength) === "recommended") ? "recommended" : "consider";
    }
  }
  return {
    recommendations: order.filter((k) => recs.has(k)).map((k) => recs.get(k)!),
    missing,
    kce,
    notRoutine: kceScope ? KCE_NOT_ROUTINE : undefined,
  };
}

/** A test whose result is already in the consultation counts as available, with its value. */
export function autoExamState(code: ExamCode, p: ConsultationState["patient"]): { status: "available"; note: string } | null {
  const n = (v: number) => String(v).replace(".", ",");
  switch (code) {
    case "fbc":
      return p.hb !== undefined ? { status: "available", note: [`Hb ${n(p.hb)} g/dL`, p.platelets !== undefined ? `plaquettes ${n(p.platelets)} G/L` : ""].filter(Boolean).join(", ") } : null;
    case "renal":
      return p.creatinineMgDl !== undefined
        ? { status: "available", note: [`créatinine ${n(p.creatinineMgDl)} mg/dL`, p.potassium !== undefined ? `K⁺ ${n(p.potassium)}` : "", p.sodium !== undefined ? `Na⁺ ${n(p.sodium)}` : ""].filter(Boolean).join(", ") }
        : null;
    case "haemostasis":
      return p.inr !== undefined ? { status: "available", note: `INR ${n(p.inr)}` } : null;
    case "hba1c":
      return p.hba1c !== undefined ? { status: "available", note: `HbA1c ${n(p.hba1c)} %` } : null;
    case "iron":
      return p.ferritin !== undefined ? { status: "available", note: `ferritine ${n(p.ferritin)} µg/L` } : null;
    case "bnp":
      return p.ntprobnp !== undefined ? { status: "available", note: `NT-proBNP ${n(p.ntprobnp)} ng/L` } : null;
    case "troponin":
      return p.troponin !== undefined ? { status: "available", note: `troponine hs ${n(p.troponin)} ng/L` } : null;
    case "albumin":
      return p.albumin !== undefined ? { status: "available", note: `albumine ${n(p.albumin)} g/L` } : null;
    default:
      return null;
  }
}

/** Suggested tests not yet requested, available or set aside. */
export function pendingExams(c: ConsultationState, result: ExamResult): ExamRecommendation[] {
  return result.recommendations.filter((r) => (c.exams[r.code]?.status ?? autoExamState(r.code, c.patient)?.status ?? "todo") === "todo");
}

// Free entry: anything typed, dictated or pasted — a dictated sentence
// (« HTA, diabète sous metformine 850 mg 2x/j, allergie pénicilline »), a
// previous consultation, a discharge letter, a referral. The text is read
// section by section when it has headings (« Antécédents : », « Traitement : »,
// « Biologie : »…), negations are honoured (« pas de diabète »), family
// history is set aside, and values are picked up wherever they are (PA, FC,
// SpO₂, poids, taille, Hb, plaquettes, INR, créatinine, HbA1c, ASA,
// Mallampati). Local and deterministic: nothing is sent anywhere, nothing
// is guessed — what isn't recognised is shown as such.

import { fold, type Catalogs } from "./catalog";
import type { Qualifier, Substances, TobaccoStatus, DrugCode } from "./history";
import type { ClinicalExam, ConsultationPatient, ConsultationState } from "./dossier";
import { CREATININE_UMOL_PER_MG_DL } from "./scores";
import type { Indication } from "./rules/types";

export interface QuickCondition {
  id: string;
  label: string;
  qualifiers: Qualifier[];
  /** Structured details read in the text (« GOLD 3 », « FA paroxystique », « sévère »). */
  details?: Record<string, string>;
  /** The words it was recognised from. */
  from: string;
}

export interface QuickTreatment {
  /** Catalogue id (CBIP products have no ATC code). */
  id: string;
  atc: string;
  name: string;
  components?: string[];
  dailyDoseMg?: number;
  from: string;
  /** Read from a brand written with one letter off (« Nexium » → ésoméprazole) : to check. */
  approximate?: boolean;
  /** A course of limited duration (« Augmentin 7 jours ») : over once these days have passed since the note. */
  courseDays?: number;
}

export interface QuickAllergy {
  allergenId?: string;
  label: string;
  reaction?: string;
  from: string;
}

/** A value picked from the text: « PA 145/85 » gives two. */
export interface QuickValue {
  key:
    | "age"
    | "weightKg"
    | "heightCm"
    | "sbp"
    | "dbp"
    | "hr"
    | "spo2"
    | "hb"
    | "platelets"
    | "inr"
    | "creatinineMgDl"
    | "hba1c"
    | "potassium"
    | "sodium"
    | "glucose"
    | "albumin"
    | "ntprobnp"
    | "troponin"
    | "ferritin";
  value: number;
  label: string;
}

export interface QuickEntryResult {
  conditions: QuickCondition[];
  /** Antecedents explicitly absent (« pas de diabète »). */
  negated: QuickCondition[];
  treatments: QuickTreatment[];
  /** Lines of a treatment section with no catalogue match — kept as free-text treatments. */
  freeTreatments: string[];
  /** Treatments of the past, not taken now (« EP 2012 traitée par Sintrom 6 mois », « Sintrom remplacé par Eliquis »). */
  pastTreatments: { id: string; name: string; from: string }[];
  allergies: QuickAllergy[];
  noKnownAllergy?: boolean;
  substances: Partial<Substances>;
  values: QuickValue[];
  sex?: "M" | "F";
  exam: ClinicalExam;
  asa?: number;
  mallampati?: 1 | 2 | 3 | 4;
  surgery?: { id: string; name: string; side?: string; plannedAt?: string; from: string };
  /** Past operations and anaesthesias (a surgical-history section, or a known procedure with a year). */
  surgicalHistory: string[];
  /** Why the patient is operated (« HDM : … », « Indication : … »). */
  indication?: string;
  /** Lines of an antecedents section nothing matched — to « Autres antécédents ». */
  history: string[];
  /** Pieces nothing matched outside any section. */
  unknown: string[];
  /** Family history, set aside. */
  ignored: string[];
  /** Pasted document (sections, long text) rather than a dictated sentence. */
  document: boolean;
}

type Section = "none" | "history" | "indication" | "surgical" | "family" | "treatment" | "allergy" | "habits" | "exam" | "biology" | "surgery" | "conclusion" | "other";

const SECTION_WORDS: [Section, RegExp][] = [
  ["family", /^(antecedents?|atcd?s?)\s+familiaux|^familia(l|ux)/],
  ["surgical", /^(antecedents?|atcd?s?)\s+(chirurgicaux|chir|operatoires|anesthesiques)|^chirurgi(e|caux)\s+anterieure|^interventions?\s+anterieures?|^anesthesies?\s+anterieures?/],
  ["history", /^(antecedents?|atcd?s?|ant\.?)(\s+medicaux|\s+personnels)?$|^(antecedents?|atcd?s?)\s+medicaux|^comorbidites|^pathologies|^probleme(s)? medica/],
  ["treatment", /^(traitements?|ttt|tt|medications?|medicaments?)(\s+(habituels?|actuels?|a domicile|en cours|chroniques?|de fond|medicamenteux|de sortie|a la sortie|a l entree|d entree|personnels?))?$/],
  ["allergy", /^allergies?$|^al$|^intolerances?$/],
  ["habits", /^(habitudes|assuetudes|intoxications?|mode de vie|toxiques)$/],
  ["exam", /^(examen(\s+clinique|\s+physique)?|ec|clinique|parametres|constantes|signes vitaux|voies aeriennes)$/],
  ["biology", /^(biologie|bio|labo(ratoire)?|analyses?|bilan(\s+sanguin|\s+biologique)?)$/],
  ["indication", /^(hdm|histoire( de la maladie)?|anamnese|indication( operatoire)?|motif( de (la )?(consultation|l intervention|l hospitalisation))?)$/],
  ["surgery", /^(intervention(\s+prevue|\s+programmee)?|chirurgie(\s+prevue|\s+programmee)?|objet|acte(\s+prevu)?|operation(\s+prevue)?)$/],
  ["conclusion", /^(conclusion|synthese|evaluation|avis|proposition|anesthesie(\s+proposee|\s+prevue)?|plan)$/],
  // Any other rubric of a letter ends the section before it: « Échocardiographie : … » after « Traitement : » is not a treatment.
  ["other", /^(echo(cardio(graphie)?)?( cardiaque)?|ett|eto|ecg|electrocardiogramme|holter|efr|epreuves? fonctionnelles? respiratoires|spirometrie|polysomnographie|polygraphie( ventilatoire)?|scintigraphie|coronarographie|epreuve d effort|test d effort|rx( thorax)?|radio(graphie)?( du thorax)?|scanner|ct|irm|evolution|discussion|diagnostics?( de sortie| principal| retenus?| final)?|motif d admission|suivi|hospitalisation|examens? complementaires?|imagerie|description|commentaires?|remarques?|resultats?)$/],
];

/** « Antécédents : HTA » → section + rest of the line; a heading alone on its line too. */
function readHeading(line: string): { section: Section; rest: string } | null {
  const m = line.match(/^\s*[-•*#]*\s*([A-Za-zÀ-ÿ .'’/]{2,45}?)\s*[:：]\s*(.*)$/);
  const head = m ? m[1] : /^[A-Za-zÀ-ÿ .'’/]{2,45}$/.test(line.trim()) ? line.trim() : null;
  if (!head) return null;
  const h = fold(head).replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim();
  for (const [section, re] of SECTION_WORDS) if (re.test(h)) return { section, rest: m ? m[2] : "" };
  return null;
}

const words = (t: string) => fold(t).split(/[^a-z0-9]+/).filter(Boolean);

/** Does `phrase` (folded words) appear in `text` words, as whole words? Returns the index of the first word, or -1. */
function phraseAt(textWords: string[], phrase: string[]): number {
  if (phrase.length === 0) return -1;
  for (let i = 0; i + phrase.length <= textWords.length; i++) {
    if (phrase.every((w, j) => textWords[i + j] === w || (w.length >= 5 && textWords[i + j].startsWith(w)))) return i;
  }
  return -1;
}
const containsPhrase = (t: string[], p: string[]) => phraseAt(t, p) >= 0;
/** « Il y a 10 ans », « à l'époque », « a reçu », « en aigu »… : what follows is the past. */
const PAST_TREATMENT = /\b(il y a \d+ (ans?|mois)|a l.?epoque|autrefois|anciennement|dans le passe|jadis|en aigu|transitoire(ment)?|temporaire(ment)?|cures? (courtes? )?de|a recu|avait recu|ayant recu|a beneficie|avait beneficie|a ete (traitee?s?|mise? sous)|avait ete (traitee?s?|mise? sous)|precedemment|auparavant)\b/;
/** « 6 mois », « pendant 10 jours » : a course ; not an interval (« 1x/6 mois », « tous les 3 mois »), an onset (« depuis 3 mois ») or a date to come (« dans 3 mois »). */
function courseDaysIn(f: string): number | undefined {
  for (const m of f.matchAll(/(\d+)\s*(jours?|j\b|semaines?|sem\b|mois)\b/g)) {
    const before = f.slice(Math.max(0, (m.index ?? 0) - 14), m.index);
    if (/(depuis|tous les|toutes les|chaque|\/|par|dans|d.ici|apres|a)\s*$/.test(before)) continue;
    if (/j\b|jours?/.test(m[2]) && !/(pendant|durant|pour|sur|x)\s*$/.test(before) && !/jours/.test(m[2])) continue;
    const n = Number(m[1]);
    return /mois/.test(m[2]) ? n * 30 : /sem/.test(m[2]) ? n * 7 : n;
  }
  return undefined;
}
/**
 * Was this treatment taken for an episode of the past rather than now? Outside the treatment section: a past marker,
 * a course among the antecedents, or a past year when the drug is not said « sous » (« EP 2012 traitée par Sintrom » : past ;
 * « AVC 2018 sous Asaflow » : now ; « depuis 2019 » : now). In the treatment section only a past marker or a span of
 * years that has ended (« Sintrom 2012-2013 »). « X remplacé par Y » : X is past, Y is now.
 */
function pastTreatment(f: string, segWords: string[], at: number, section: string | undefined): boolean {
  const inTreatmentSection = section === "treatment";
  const swap = segWords.findIndex((w) => /^remplacee?s?$/.test(w));
  if (swap >= 0 && segWords[swap + 1] === "par") return at < swap;
  if (PAST_TREATMENT.test(f)) return true;
  const year = new Date().getFullYear();
  const ended = [...f.matchAll(/\b((?:19|20)\d{2})\s*(?:-|–|a|au)\s*((?:19|20)\d{2})\b/g)].some((m) => Number(m[2]) <= year - 1);
  if (inTreatmentSection) return ended;
  // A course written among the antecedents (« Phlébite, Xarelto 3 mois ») is over ; elsewhere (a letter, free text)
  // its duration is kept and the reader decides from the date of the note
  if (ended || (section === "history" && courseDaysIn(f) !== undefined)) return true;
  const pastYear = [...f.matchAll(/\b((?:19|20)\d{2})\b/g)].some((m) => Number(m[1]) <= year - 1 && !/depuis\s*(?:le |l.annee |\w+ )?$/.test(f.slice(Math.max(0, (m.index ?? 0) - 22), m.index)));
  const sous = segWords.slice(Math.max(0, at - 3), at).includes("sous");
  const depuis = segWords.slice(0, at).includes("depuis");
  return pastYear && !sous && !depuis;
}
/** A drug class said in a sentence (« sous insuline ») rather than a product. */
const GENERIC_DRUG_WORDS = new Set(["insuline", "insulines", "heparine", "oxygene", "fer", "iode", "calcium", "potassium", "magnesium", "vitamine", "vitamines", "antibiotique", "antibiotiques", "corticoides", "morphine"]);

/** Short keywords (IC, EP, ID…) are too ambiguous in running text unless written in capitals. */
function keywordAt(segment: string, segWords: string[], keyword: string): number {
  const kw = words(keyword);
  if (kw.length === 0) return -1;
  if (kw.join("").length <= 3) {
    if (keyword !== keyword.toUpperCase()) return -1;
    // A letter with an accent is a letter: « PRÉLÈVEMENT » does not start with the abbreviation « PR »
    const m = new RegExp(`(^|[^A-Za-zÀ-ÖØ-öø-ÿ])${keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-zÀ-ÖØ-öø-ÿ]|$)`).exec(segment);
    // « PR 210 ms », « QRS 120 » : a measurement, not the abbreviation of a disease.
    // (a year is not a measurement: « PAC 2015 », « EP 2012 »)
    const rest = m ? segment.slice(m.index + m[0].length - m[2].length) : "";
    if (m && /^\s*[:=]?\s*\d/.test(rest) && !/^\s*(?:en\s+)?(?:19|20)\d{2}(?!\s*(?:ms|mg|mm|ml|g|%|\/))\b/.test(rest)) return -1;
    return m ? words(segment.slice(0, m.index + m[1].length)).length : -1;
  }
  return phraseAt(segWords, kw);
}

const QUALIFIER_WORDS: [Qualifier, RegExp][] = [
  ["poorlyControlled", /mal (contr|equilibr)|desequilibr|non contr|instable|non appareill/],
  ["severe", /severe|serre|terminal|decompens|grave/],
  ["recent", /recent|il y a (\d|un|une|deux|trois) (sem|jour|mois)/],
];

/** « pas de », « absence de », « sans », « nie », « ni » just before the keyword, in the same clause. */
const NEGATION = /\b(pas d[e']?|pas de notion d[e']?|absence d[e']?|sans|ni|nie|aucun(e)?|negatif|exclu(e)?|jamais eu d[e']?)\s*$/;
/** A question answered after it: « Schizophrénie ? non », « Diabète : non », « Asthme : nég. ». */
/** Looked for, not found to be: « test d'hypotension orthostatique », « dépistage du SAOS », « suspicion d'angor ». */
const SOUGHT_BEFORE = /(?:^| )(?:test|tests|depistage|recherche|suspicion|suspecte|exclure|eliminer|screening)(?: (?:de|d|du|des|la|le|l|une|un|d une|d un))*$/;
const NEGATED_ANSWER = /(?:\?|:)\s*(?:non|neg(?:atif|ative)?|0|absent(?:e)?)\s*\.?$/;
/** Not done yet: « TAVI prévue », « greffe rénale en attente », « pacemaker à discuter ». */
const PLANNED_SEGMENT = /\b(prevue?s?|programmee?s?|en attente|a prevoir|envisagee?s?|a discuter|a programmer|proposee?s?|candidate? a|en vue d|bilan pre ?greffe|sur liste)\b/;
/** Antecedents that are a procedure or a device: not one the patient has yet when it is only planned. */
const PROCEDURE_CONDITIONS = new Set([
  "bioprosthetic_valve", "mechanical_valve", "kidney_transplant", "transplant", "heart_transplant", "cabg", "coronary_stent", "pacemaker", "lvad",
  "stoma", "bariatric_history", "central_line", "joint_prosthesis", "tracheostomy", "vp_shunt", "asplenia", "dialysis",
]);
/** Same words, another disease: « hypertension artérielle pulmonaire » or « hypertension portale » is not HTA. */
const NOT_THIS: Record<string, RegExp> = {
  hypertension: /\bhypertension (arterielle )?(pulmonaire|portale|intracranienne|intra cranienne|oculaire|intraoculaire)\b|\bhtap\b|\bhtic\b/,
  // « Hépatite B Ac Surface 120 UI/L », « vacciné contre l'hépatite B », « sérologie hépatite C négative » : a test or a
  // vaccine, not the disease (unless an infection is written: chronic, carrier, AgHBs positive, viral load, antiviral drug)
  viral_hepatitis: /^(?!.*\b(chronique|active|porteu(?:r|se)|portage|cirrhose|ag ?hbs (?:positif|\+)|charge virale|antivira\w*|tenofovir|entecavir|sofosbuvir|guerie?|traitee?)\b).*\b(vaccin\w*|immunis\w*|serologi\w*|dosage|depistage|anticorps|ac|anti ?hb[sc]|ui ?\/ ?m?l|mui|negati\w*|neg)\b/,
  // Short words of a report, not a disease: « QT/QTc 400/430 ms », « intervalle QT normal » (QT long only when it is said
  // long), « PR 160 ms », « intervalle PR normal » (ECG), « O2 2 L/min si SpO2 < 92 % » (oxygen in hospital, not at home),
  // « frottis COVID négatif », « interprété par » (not an interpreter)
  long_qt: /^(?!.*(qt long|long qt|qtc? (?:est )?(?:allonge|prolonge|long)|allongement (?:de l.intervalle |du )?qt|brugada|torsade)).*\bqt/,
  rheumatoid: /\b(ecg|rythme|sinusal|qrs|qtc?|intervalle|espace|bpm|axe|repolarisation|bav|onde)\b|\bpr (?:normal|court|long|allonge|\d)/,
  home_o2: /^(?!.*(domicile|long cours|chronique|oxygenodependan|oxygeno-dependan|concentrateur|\bold\b|insuffisance respiratoire)).*\bo2\b/,
  covid_recent: /\b(frottis|test|depistage|pcr|antigenique|vaccin\w*|screening|precautions?|isolement|mesures?)\b[^.]{0,25}covid|covid\w*(?:[ -]?19)?\s*:?\s*(negati|neg\b|non\b|exclu)/,
  interpreter: /^(?!.*(ne parle pas|ne comprend pas|\b(?:un|une|l|d|avec|via|par un|besoin d un|necessite un|necessite une|sans) interprete\b)).*interpret/,
  // « diabète non insulinorequérant », « DT2 non insulino-traité », « pas sous insuline » : not insulin-treated
  diabetes_insulin: /\b(non|pas) (sous )?insulin|\bsans insuline\b/,
  // A stent or an angioplasty of a leg, the neck or a kidney is not coronary (unless the coronary is named as well)
  coronary: /^(?!.*(corona|\biva\b|\bcd\b|circonflexe|\binterventriculaire|\bmarginale|\bdiagonale|\btronc commun|infarctus|\bidm\b|angor|\bsca\b)).*\b(stent\w*|angioplast\w*|endoprothese)\b.*\b(femora\w*|ili?aque\w*|illiaque\w*|carotid\w*|renal\w*|poplit\w*|peripheri\w*|jambi\w*|tibia\w*|sous[- ]?clavi\w*|vertebra\w*|biliaire\w*|ureter\w*|colique\w*|oesophag\w*|trache\w*|bronch\w*|aorte abdominale|membres? inferieurs?)/,
  coronary_stent: /^(?!.*(corona|\biva\b|\bcd\b|circonflexe|\binterventriculaire|\bmarginale|\bdiagonale|\btronc commun)).*\b(femora\w*|ili?aque\w*|illiaque\w*|carotid\w*|renal\w*|poplit\w*|peripheri\w*|jambi\w*|tibia\w*|sous[- ]?clavi\w*|vertebra\w*|biliaire\w*|ureter\w*|colique\w*|oesophag\w*|trache\w*|bronch\w*|aorte abdominale|membres? inferieurs?)/,
  // « Mise en place de PAC », « PAC de chimiothérapie » : a port (chambre implantable), not a bypass
  cabg: /\b(mise en place|pose|placement|retrait|ablation|ablation|explantation|changement|infection|thrombose)( d un| du| de| d)? pac\b|\bpac\b.{0,40}(chimio|chambre|port|veine|veineu|jugulaire|sous[- ]clavi|picc|cathet|oncolog)|(chimio|chambre|oncolog).{0,40}\bpac\b/,
};
/** « Chimiothérapie récente » is not a chemotherapy finished years ago. */
function oldTreatment(f: string): boolean {
  if (/\b(terminee?|finie?|achevee?|ancienne?|en remission|il y a \d+ ans|dans l enfance|remonte a)\b/.test(f)) return true;
  const years = [...f.matchAll(/\b(19|20)\d{2}\b/g)].map((m) => Number(m[0]));
  return years.length > 0 && Math.max(...years) <= new Date().getFullYear() - 2;
}
const RECENT_ONLY = new Set(["chemotherapy", "covid_recent"]);
/** An infarct written with its year (« STEMI en 2014 », « 2014 : syndrome coronarien aigu ») or as old: a coronary disease, not one < 3 months. */
function oldEvent(f: string): boolean {
  if (/\b(recent|il y a (\d|un|une|deux|trois) (sem|jour|mois))/.test(f)) return false;
  if (/\b(ancien(ne)?|sequellaire|sequelle|il y a \d+ ans|remonte a)\b/.test(f)) return true;
  const year = new Date().getFullYear();
  return [...f.matchAll(/\b(19|20)\d{2}\b/g)].some((m) => Number(m[0]) <= year - 1);
}
/** Words that may stand between a negation and its object: « pas de signe indirect d'HTP », « absence d'argument pour une ischémie ». */
const NEGATION_FILLER = new Set(["de", "d", "e", "du", "des", "la", "le", "l", "un", "une", "signe", "signes", "esigne", "indirect", "indirects", "direct", "directs", "argument", "arguments", "objectif", "objectifs", "pour", "element", "elements", "en", "faveur", "notion", "trace", "image", "images", "evocateur", "evocatrice", "evocateurs", "suspect", "suspecte", "notable", "significatif", "significative", "franc", "franche", "typique", "evidence", "lesion", "lesions", "nouvelle", "nouveau"]);
function negatedBefore(segWords: string[], at: number): boolean {
  for (let i = at - 1; i >= Math.max(0, at - 6); i--) {
    if (/^(pas|sans|absence|aucun|aucune|ni|nie|jamais|exclu|exclue)$/.test(segWords[i])) return true;
    if (!NEGATION_FILLER.has(segWords[i])) return false;
  }
  return false;
}
/** Said normal after it: « Valve aortique : sans particularité », « intervalle QT normal », « HTP : non retrouvée ». */
const NORMAL_AFTER = /^(?:\S+ ){0,2}(sans particularite|normale?s?|ras|absente?s?|negati(?:f|ve)s?|non (?:retrouvee?s?|objectivee?s?|connue?s?|visualisee?s?)|ecartee?s?|exclue?s?|dans les normes|physiologiques?)\b/;
// The answer written right after the word, alone: « angor neg », « dyspnée nég. », « syncope 0 », « HTA non »,
// « palpitations - », « angor (-) » (a review of systems), never « diabète non insulinodépendant » or « HTA non traitée »
const DENIED_AFTER = /^(?:neg|nul(?:le)?|0|non|absente?|niee?|ras)$/;
const DENIED_SIGN = /(?:^|\s)(?:\(\s*-\s*\)|-{1,2}|ø|∅)\s*\.?$/i;

/** Damerau-Levenshtein distance, capped (brand names misspelt: « Nexium » for « Nexiam »). */
function distance(a: string, b: string, cap = 2): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    let best = cap + 1;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      best = Math.min(best, d[i][j]);
    }
    if (best > cap) return cap + 1;
  }
  return d[a.length][b.length];
}
const FAMILY = /\b(mere|pere|frere|soeur|fils|fille|grand[- ]?(pere|mere)|oncle|tante|cousin|familia(l|ux)|dans la famille)\b/;

/** Clauses: split on , ; « et » « + » and sentence ends — but not inside parentheses nor in a decimal (« 7,8 % »). */
function splitSegments(text: string): string[] {
  // Protect parentheses and decimal commas, split, then restore.
  let depth = 0;
  let masked = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    const decimal = ch === "," && /\d/.test(text[i - 1] ?? "") && /\d/.test(text[i + 1] ?? "");
    masked += (depth > 0 && (ch === "," || ch === ";")) || decimal ? "\u0001" : ch;
  }
  return masked
    .split(/[\n;,]+|\s+(?:et|\+)\s+|\.\s+|\s+-\s+/i)
    .map((s) => s.replace(/\u0001/g, ",").replace(/^[\s\-•*]+/, "").trim())
    .filter(Boolean);
}

const num = (s: string) => Number(s.replace(/\s/g, "").replace(",", "."));

/** Values anywhere in the text. */
function readValues(text: string): { values: QuickValue[]; asa?: number; mallampati?: 1 | 2 | 3 | 4; sex?: "M" | "F" } {
  const f = fold(text);
  const values: QuickValue[] = [];
  const push = (key: QuickValue["key"], value: number, label: string) => {
    if (Number.isFinite(value) && !values.some((v) => v.key === key)) values.push({ key, value, label });
  };
  const bp = f.match(/\b(?:pa|ta|tension(?: arterielle)?|pression(?: arterielle)?)\s*:?\s*(\d{2,3})\s*[/-]\s*(\d{2,3})/);
  if (bp) {
    push("sbp", Number(bp[1]), `PAS ${bp[1]}`);
    push("dbp", Number(bp[2]), `PAD ${bp[2]}`);
  }
  const hr = f.match(/\b(?:fc|pouls|frequence cardiaque|freq\.? card\.?)\s*:?\s*(\d{2,3})/) ?? f.match(/\b(\d{2,3})\s*(?:bpm|batt)/);
  if (hr) push("hr", Number(hr[1]), `FC ${hr[1]}`);
  const sat = f.match(/\b(?:spo2|sao2|sat(?:uration)?(?: en o2| en oxygene| air ambiant| aa)?)\s*:?\s*(\d{2,3})\s*%?/);
  if (sat) push("spo2", Number(sat[1]), `SpO₂ ${sat[1]} %`);
  const w = f.match(/\b(?:poids|pds)\s*:?\s*(\d{2,3}(?:[.,]\d)?)\s*(?:kg)?/) ?? f.match(/\b(\d{2,3}(?:[.,]\d)?)\s*kg\b/);
  if (w) push("weightKg", num(w[1]), `poids ${w[1]} kg`);
  const h = f.match(/\btaille\s*:?\s*(\d)\s*[.,m]\s*(\d{2})/) ?? f.match(/\b(1)\s*[.,m]\s*(\d{2})\s*m?\b(?=[^%]*$)/m);
  const hcm = f.match(/\b(?:taille\s*:?\s*)?(1\d{2}|2[0-2]\d)\s*cm\b/);
  if (h && /taille/.test(h[0])) push("heightCm", Number(h[1]) * 100 + Number(h[2]), `taille ${h[1]},${h[2]} m`);
  else if (hcm) push("heightCm", Number(hcm[1]), `taille ${hcm[1]} cm`);
  const age = f.match(/\b(\d{1,3})\s*ans\b/);
  if (age && Number(age[1]) <= 110) push("age", Number(age[1]), `${age[1]} ans`);
  const hb = f.match(/\b(?:hb|hgb|hemoglobine)\s*:?\s*(\d{1,3}(?:[.,]\d)?)\s*(g\/dl|g\/l|g%)?/);
  if (hb) {
    const v = num(hb[1]);
    push("hb", hb[2] === "g/l" || v > 25 ? Math.round(v) / 10 : v, `Hb ${hb[1]}${hb[2] ? ` ${hb[2]}` : ""}`);
  }
  const plt = f.match(/\b(?:plaquettes|plaq|plq|plt|thrombocytes)\.?\s*:?\s*(\d{1,3}(?:[ .]?\d{3})?)\s*(?:g\/l|\/mm3|\/µl|\/ul|x ?10)?/);
  if (plt) {
    const v = num(plt[1].replace(/[ .]/g, ""));
    push("platelets", v > 2000 ? Math.round(v / 1000) : v, `plaquettes ${plt[1]}`);
  }
  const inr = f.match(/\binr\s*:?\s*(\d(?:[.,]\d{1,2})?)/);
  if (inr) push("inr", num(inr[1]), `INR ${inr[1]}`);
  const cr = f.match(/\b(?:creat(?:inine|inemie)?|cr)\s*:?\s*(\d{1,4}(?:[.,]\d{1,2})?)\s*(mg\/dl|mg\/l|µmol\/l|umol\/l|µmol|umol)?/);
  if (cr) {
    const v = num(cr[1]);
    const mgdl = cr[2]?.startsWith("mg/l") ? v / 10 : cr[2]?.includes("mol") || v > 20 ? Math.round((v / CREATININE_UMOL_PER_MG_DL) * 100) / 100 : v;
    push("creatinineMgDl", mgdl, `créatinine ${cr[1]}${cr[2] ? ` ${cr[2]}` : ""}`);
  }
  const a1c = f.match(/\b(?:hba1c|hb a1c|hemoglobine glyquee|glycohemoglobine)\s*:?\s*(\d{1,3}(?:[.,]\d)?)\s*(%|mmol\/mol)?/);
  if (a1c) {
    const v = num(a1c[1]);
    push("hba1c", a1c[2] === "mmol/mol" || v > 20 ? Math.round((v / 10.929 + 2.15) * 10) / 10 : v, `HbA1c ${a1c[1]}${a1c[2] ? ` ${a1c[2]}` : " %"}`);
  }
  const k = f.match(/\b(?:k\+?|kaliemie|potassium)\s*:?\s*(\d(?:[.,]\d{1,2})?)\s*(?:mmol|meq)?/);
  if (k) push("potassium", num(k[1]), `K⁺ ${k[1]}`);
  const na = f.match(/\b(?:na\+?|natremie|sodium)\s*:?\s*(1\d{2})\b/);
  if (na) push("sodium", num(na[1]), `Na⁺ ${na[1]}`);
  const glu = f.match(/\b(?:glycemie|glucose|gly)\s*:?\s*(\d{1,4}(?:[.,]\d{1,2})?)\s*(mg\/dl|g\/l|mmol\/l)?/);
  if (glu) {
    const v = num(glu[1]);
    const mgdl = glu[2] === "g/l" || (!glu[2] && v < 5) ? v * 100 : glu[2] === "mmol/l" || (!glu[2] && v < 35) ? Math.round(v * 18) : v;
    push("glucose", mgdl, `glycémie ${glu[1]}${glu[2] ? ` ${glu[2]}` : ""}`);
  }
  const alb = f.match(/\b(?:albumine|albuminemie)\s*:?\s*(\d{1,2}(?:[.,]\d)?)\s*(g\/l|g\/dl)?/);
  if (alb) {
    const v = num(alb[1]);
    push("albumin", alb[2] === "g/dl" || v < 7 ? v * 10 : v, `albumine ${alb[1]}${alb[2] ? ` ${alb[2]}` : ""}`);
  }
  const bnp = f.match(/\bnt-?probnp\s*:?\s*(\d{1,6})/);
  if (bnp) push("ntprobnp", num(bnp[1]), `NT-proBNP ${bnp[1]}`);
  const trop = f.match(/\b(?:troponine|tnt|tni|trop)(?:\s*(?:t|i))?(?:\s*hs)?\s*:?\s*(\d{1,5}(?:[.,]\d{1,3})?)/);
  if (trop) push("troponin", num(trop[1]), `troponine ${trop[1]}`);
  const fer = f.match(/\bferritine\s*:?\s*(\d{1,5})/);
  if (fer) push("ferritin", num(fer[1]), `ferritine ${fer[1]}`);
  const roman = (s: string) => ({ i: 1, ii: 2, iii: 3, iv: 4, v: 5 })[s] ?? Number(s);
  const asa = f.match(/\basa\s*:?\s*(iv|v|i{1,3}|[1-5])\b/);
  const mp = f.match(/\b(?:mallampati|mp)\s*:?\s*(iv|i{1,3}|[1-4])\b/);
  const sex = /\b(madame|mme|patiente|nee le|femme|fillette|fille\s+(de\s+)?\d+|sexe\s*:?\s*f)\b/.test(f) ? "F" : /\b(monsieur|mr|m\. [a-z]|ne le|homme|garcon|sexe\s*:?\s*m)\b/.test(f) ? "M" : undefined;
  return { values, asa: asa ? roman(asa[1]) : undefined, mallampati: mp ? (roman(mp[1]) as 1 | 2 | 3 | 4) : undefined, sex };
}

/** Findings of the examination, with their negations (« pas de souffle »). */
function readExam(text: string): ClinicalExam {
  const f = fold(text);
  const neg = (re: RegExp) => {
    const m = re.exec(f);
    return m ? NEGATION.test(f.slice(Math.max(0, m.index - 30), m.index)) : null;
  };
  const exam: ClinicalExam = {};
  const murmur = neg(/souffle (cardiaque|systolique|diastolique|aortique|mitral)|\bsouffle\b(?! court| d'effort)/);
  if (murmur === false) exam.heart = "murmur";
  else if (/b1 ?b2 (reguliers|bien frappes|normaux)|auscultation cardiaque (normale|sp|rp)|auscultation cardio-?pulmonaire (normale|sp)|cardio-?pulmonaire (normale|sp|rp)/.test(f) || murmur === true) exam.heart = "normal";
  if (/rythme irregulier|arythmie complete|irregulier a l'auscultation/.test(f)) exam.heart = "irregular";
  if (neg(/crepitants|crepitations|rales crepitants/) === false) exam.lungs = "crackles";
  else if (neg(/sibilants|sibilances|wheezing/) === false) exam.lungs = "wheeze";
  else if (/murmure vesiculaire (diminue|abaisse)|mv diminue/.test(f)) exam.lungs = "diminished";
  else if (/murmure vesiculaire (normal|symetrique|bien percu)|auscultation pulmonaire (normale|sp|rp)|cardio-?pulmonaire (normale|sp|rp)|mv (normal|symetrique)/.test(f)) exam.lungs = "normal";
  if (neg(/oedemes? (des membres inferieurs|des mi|periph|malleolaires?)|\bomi\b/) === false) exam.edema = true;
  if (neg(/turgescence jugulaire|\btj\b/) === false) exam.jvd = true;
  if (/capital veineux (pauvre|mediocre|difficile)|abord veineux difficile|veines? difficiles?/.test(f)) exam.veins = "difficult";
  // ECG (manual, chap. 51).
  const ecg: NonNullable<ClinicalExam["ecg"]> = {};
  const ms = (re: RegExp) => {
    const m = re.exec(f);
    if (!m) return undefined;
    const v = Number(m[1].replace(",", "."));
    return v < 1 ? Math.round(v * 1000) : Math.round(v);
  };
  ecg.qtcMs = ms(/\bqtc\s*(?:=|:|de|a)?\s*(\d{3}|0[.,]\d{2,3})\s*(?:ms)?/);
  ecg.prMs = ms(/\bpr\s*(?:=|:|de|a)?\s*(\d{2,3}|0[.,]\d{2,3})\s*ms/);
  ecg.qrsMs = ms(/\bqrs\s*(?:=|:|de|a)?\s*(\d{2,3}|0[.,]\d{2,3})\s*ms/);
  // The rhythm only when the sentence is about the ECG (« FA paroxystique » in the history is not today's rhythm).
  const ecgText = (f.match(/\becg\b[^.\n]*/g) ?? []).join(" ");
  if (/\b(rs|rythme sinusal|sinusal)\b/.test(ecgText)) ecg.rhythm = "sinus";
  if (/fibrillation (auriculaire|atriale)|\bfa\b|\bacfa\b/.test(ecgText)) ecg.rhythm = "af";
  else if (/\bflutter\b/.test(ecgText)) ecg.rhythm = "flutter";
  else if (/electro-?entraine|entraine par (le |un )?pace/.test(ecgText)) ecg.rhythm = "paced";
  const findings: NonNullable<typeof ecg.findings> = [];
  const push = (code: (typeof findings)[number], re: RegExp) => {
    if (neg(re) === false) findings.push(code);
  };
  push("lbbb", /\bbbg\b|bloc de branche gauche/);
  push("rbbb", /\bbbd\b|bloc de branche droit/);
  push("lafb", /\bhbag\b|hemibloc anterieur/);
  push("lpfb", /\bhbpg\b|hemibloc posterieur/);
  push("avb1", /\bbav (1|i|du 1er|de 1er|1er degre)\b|bav du premier degre/);
  push("mobitz2", /mobitz (2|ii)\b/);
  push("mobitz1", /mobitz (1|i)\b|wenckebach/);
  push("avb3", /\bbav (3|iii|complet)\b|bav du 3e degre|bloc (auriculo-ventriculaire|av) complet/);
  push("lvh", /\bhvg\b|hypertrophie ventriculaire gauche/);
  push("q_waves", /ondes? q\b/);
  push("delta", /onde delta|pre-?excitation/);
  push("brugada", /brugada/);
  if (findings.length) ecg.findings = findings;
  for (const k of Object.keys(ecg) as (keyof typeof ecg)[]) if (ecg[k] === undefined) delete ecg[k];
  if (Object.keys(ecg).length) exam.ecg = ecg;
  return exam;
}

/** « 1-0-1 », « 2x/j », « matin et soir » → doses per day. */
function timesPerDay(f: string): number | null {
  const schema = f.match(/\b(\d(?:[.,]5)?)\s*-\s*(\d(?:[.,]5)?)\s*-\s*(\d(?:[.,]5)?)(?:\s*-\s*(\d(?:[.,]5)?))?\b/);
  if (schema) return [schema[1], schema[2], schema[3], schema[4] ?? "0"].reduce((s, x) => s + num(x), 0) || null;
  const times = f.match(/(\d)\s*(?:x|fois)\s*(?:\/|par)?\s*(?:j|jour)\b/);
  if (times) return Number(times[1]);
  if (/matin et soir|2 fois|deux fois/.test(f)) return 2;
  if (/3 fois|trois fois|matin,? midi et soir/.test(f)) return 3;
  if (/\b(le matin|le soir|au coucher|1 ?x ?\/ ?j|une fois par jour|par jour|\/j)\b/.test(f)) return 1;
  return null;
}

type Cats = Pick<Catalogs, "conditions" | "medications" | "allergens"> & Partial<Pick<Catalogs, "surgeries">>;

/**
 * What a catalogue label is dictated as: the whole label, each part of
 * « AVC / AIT », without its parenthesis, and the proper name of
 * « Maladie de Parkinson » or « Syndrome de Marfan ».
 */
function labelTerms(label: string): string[] {
  const parts = label
    .replace(/\([^)]*\)/g, " ")
    .split(/\s*\/\s*/)
    .map((p) => p.trim());
  const out = [label, ...parts];
  for (const p of parts) {
    const m = p.match(/^(?:maladie|syndrome|myopathie) de (.+)$/i);
    if (m) out.push(m[1]);
  }
  return [...new Set(out)].filter((t) => t.replace(/[^\p{L}]/gu, "").length >= 3);
}

export function parseQuickEntry(text: string, catalogs: Cats): QuickEntryResult {
  const result: QuickEntryResult = { conditions: [], negated: [], treatments: [], freeTreatments: [], pastTreatments: [], allergies: [], substances: {}, values: [], exam: {}, surgicalHistory: [], history: [], unknown: [], ignored: [], document: false };
  const all = fold(text);

  // --- Sections -------------------------------------------------------------------------
  const lines: { section: Section; text: string }[] = [];
  let section: Section = "none";
  let sectionsSeen = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const heading = readHeading(line);
    if (heading) {
      section = heading.section;
      sectionsSeen++;
      if (heading.rest.trim()) lines.push({ section, text: heading.rest.trim() });
      continue;
    }
    lines.push({ section, text: line });
  }
  result.document = sectionsSeen > 0 || text.length > 300 || lines.length > 4;

  // --- Values, exam, habits (whole text) ------------------------------------------------
  const v = readValues(text);
  result.values = v.values;
  result.asa = v.asa;
  result.mallampati = v.mallampati;
  result.sex = v.sex;
  result.exam = readExam(text);

  let tobacco: TobaccoStatus | undefined;
  if (/(ancien(ne)?|ex)[- ]?(fumeu|tabagi)|sevre(e)? du tabac|tabac sevre|arret du tabac|a arrete de fumer|tabagisme (sevre|ancien)/.test(all)) tobacco = "former";
  // A form's answer (« Fumeur : Non », « Fumeur » then « Non » on the next line) is read as written
  else if (/non[- ]?fumeu|ne fume pas|jamais fume|pas de (tabac|tabagisme|fumeu)|(tabac|tabagisme|fumeu(r|se))\s*:?\s*(0|non|neant|-)(?![a-z0-9])/.test(all)) tobacco = "never";
  // The word alone (« Tabac » : a form's label left unanswered) says nothing: smoking is said, or answered yes or with a quantity
  // A bare « Fumeur » label line is not an answer either
  else if (/\b(tabac|tabagisme|fumeu(r|se))\s*:?\s*(oui|actif|actuel|\+|\d)/.test(all) ||
    /\bfumeu|\bfume\b|\bcigarettes?\b|\btabagique\b|tabagisme (actif|actuel)/.test(all.replace(/^[ \t]*fumeu(r|se)[ \t]*:?[ \t]*$/gm, ""))) tobacco = "current";
  if (tobacco) result.substances.tobacco = tobacco;
  const pa = all.match(/(\d+(?:[.,]\d+)?)\s*(?:u?pa\b|p\.?a\.?(?=\s|$|[,;)])|paquets?[- ]?ann)/);
  if (pa) result.substances.packYears = num(pa[1]);
  const alcohol = all.match(/(\d+(?:[.,]\d+)?)\s*(?:u\b|unites?|verres?|bieres?|verres? de vin)\s*(?:\/|par\s+)?\s*(j\b|jour|sem|semaine)/);
  if (alcohol) result.substances.alcoholUnitsPerWeek = num(alcohol[1]) * (alcohol[2].startsWith("j") ? 7 : 1);
  if (/ethylisme (chronique|actif)|alcoolisme|dependance (a l')?alcool|sevrage alcool|ethylo-?dependan/.test(all)) result.substances.alcoholDependence = true;
  const drugs: DrugCode[] = [];
  if (/cannabis|joint|marijuana|thc\b/.test(all)) drugs.push("cannabis");
  if (/cocaine|coke\b/.test(all)) drugs.push("cocaine");
  if (/heroine|methadone|subutex|suboxone/.test(all)) drugs.push("opioids");
  if (/amphetamine|mdma|ecstasy|speed\b/.test(all)) drugs.push("amphetamines");
  if (drugs.length) result.substances.drugs = drugs;
  const aboutSubstances = (seg: string) => /fum|tabac|cigarette|paquet|alcool|biere|verre|vin\b|cannabis|joint|cocaine|heroine|drogue|ethyl/.test(fold(seg));
  const aboutValues = (seg: string) =>
    /\b(pa|ta|fc|spo2|sat|poids|taille|hb|inr|creat|plaquettes|plaq|hba1c|asa|mallampati|imc|bmi|kg|cm|mmhg|\/min|k\+?|na\+?|kaliemie|natremie|glycemie|albumine|nt-?probnp|troponine|ferritine)\b|\d+\s*ans\b/.test(fold(seg));

  // --- Planned intervention ---------------------------------------------------------------
  const surgeries = catalogs.surgeries ?? [];
  const findSurgery = (seg: string) => {
    const sw = words(seg);
    // The most specific name wins: « néphrectomie partielle » over « néphrectomie ».
    let best: { s: (typeof surgeries)[number]; len: number } | undefined;
    for (const s of surgeries)
      for (const k of [s.name, ...(s.aka ?? [])]) {
        const kw = words(k);
        if (fold(k).length >= 3 && containsPhrase(sw, kw) && (!best || kw.length > best.len)) best = { s, len: kw.length };
      }
    return best?.s;
  };
  const planned = lines.find((l) => l.section === "surgery") ?? lines.find((l) => /\b(prevue?|programmee?|en vue d|pour (une|un|la|le)|candidat a)\b/.test(fold(l.text)) && findSurgery(l.text));
  if (planned) {
    const s = findSurgery(planned.text);
    if (s) {
      const f = fold(planned.text);
      const side = /\bdroit(e)?\b|\bd\b/.test(f) ? "droit" : /\bgauche\b|\bg\b/.test(f) ? "gauche" : /bilateral/.test(f) ? "bilatéral" : undefined;
      const d = f.match(/(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})(?:\s*(?:a|,)?\s*(\d{1,2})\s*h\s*(\d{2})?)?/);
      let plannedAt: string | undefined;
      if (d) {
        const y = d[3].length === 2 ? `20${d[3]}` : d[3];
        const pad = (x: string | undefined, dflt: string) => (x ?? dflt).padStart(2, "0");
        plannedAt = `${y}-${pad(d[2], "01")}-${pad(d[1], "01")}T${pad(d[4], "08")}:${pad(d[5], "00")}`;
      }
      result.surgery = { id: s.id, name: s.name, side, plannedAt, from: planned.text };
    }
  }

  // --- Line by line, clause by clause ---------------------------------------------------
  let allergyContext = false;
  for (const line of lines) {
    if (line.section === "family") {
      result.ignored.push(line.text);
      continue;
    }
    if (line === planned && line.section === "surgery") continue;
    // The history of the illness goes to the intervention; its words still count (« masse rénale » → cancer).
    if (line.section === "indication" && line.text.trim()) result.indication = [result.indication, line.text.trim()].filter(Boolean).join(" ");
    const inSurgical = line.section === "surgical";
    if (line.section === "allergy" && (/\b(aucune|pas d|neant|nka|ras|0)\b|^non\b|^n\.?\s?c\.?$|^inconnue?s?$|^non connue?s?$/.test(fold(line.text).trim()) || /^[\s/\\.\-–—?]*$/.test(line.text))) {
      result.noKnownAllergy = true;
      continue;
    }
    for (const segment of splitSegments(line.text)) {
      const f = fold(segment);
      const segWords = words(segment);
      let matched = false;

      // Allergies: an allergy section, « allergie à … », « AL : … » and the continuation « … et au latex ».
      const continuation: RegExpMatchArray | null = allergyContext ? f.match(/^(?:aux|au|a la|a l'|a)\s+(.*)$/) : null;
      const allergyMatch: RegExpMatchArray | null =
        continuation ??
        (line.section === "allergy" ? f.match(/^(.*)$/) : null) ??
        f.match(/^(?:allergi(?:e|es|que)s?|al\b)\s*(?::|aux\b|au\b|a la\b|a l'|a\b)?\s*(.*)$/) ??
        f.match(/allergi(?:e|es|que)s?\s+(?:aux\b|au\b|a la\b|a l'|a\b)?\s*(.*)$/);
      allergyContext = !!allergyMatch;
      if (allergyMatch) {
        const rest = allergyMatch[1].trim();
        if (/^(aucune|pas d|neant|non|nka|ras|0)\b|^n\.?\s?c\.?$|^[\s/\\.\-–—?]*$/.test(rest) || /pas d'allergie|aucune allergie|allergie\s*:\s*(0|non|neant)/.test(f)) {
          result.noKnownAllergy = true;
          continue;
        }
        const restWords = words(rest);
        const found = catalogs.allergens.filter((a) => [a.label, ...a.keywords].some((k) => fold(k).length >= 3 && containsPhrase(restWords, words(k))));
        const inBrackets = segment.match(/\(([^)]{2,60})\)/)?.[1];
        const namesAllergen = (t: string) => catalogs.allergens.some((a) => [a.label, ...a.keywords].some((k) => fold(k).length >= 2 && containsPhrase(words(t), words(k))));
        const afterColon = segment.replace(/\([^)]*\)/g, "").match(/[:–—]\s*([^:]{3,60})$/)?.[1]?.trim();
        // « (PCI) », « (AINS) » : an abbreviation of the allergen, not the reaction
        const reaction = inBrackets && inBrackets.length >= 3 && !/^[A-Z0-9 .-]{2,6}$/.test(inBrackets.trim()) && !namesAllergen(inBrackets) ? inBrackets : afterColon && !namesAllergen(afterColon) ? afterColon : undefined;
        for (const a of found) if (!result.allergies.some((x) => x.allergenId === a.id)) result.allergies.push({ allergenId: a.id, label: a.label, reaction, from: segment });
        if (!found.length && rest) {
          const label = segment.replace(/\([^)]*\)/g, "").replace(/^.*?allergi\w*\s*(?:aux\s|au\s|à la\s|à l'|à\s)?\s*/i, "").replace(/^(?:aux|au|à la|à l'|à)\s+/i, "").replace(/\s*[:–—]\s*[^:]*$/, "").trim() || rest;
          result.allergies.push({ label, reaction, from: segment });
        }
        continue;
      }

      // Treatments: catalogue names and brands (the whole CBIP), with the dose next to them and how often.
      // « Buprénorphine (substitution) » is dictated « buprénorphine » and
      // « Colécalciférol (vitamine D) » « vitamine D »; a phrase counts once,
      // for the first treatment it names.
      // Candidates first: the product named by the most words wins (« Prolopa 125 » is one product, not two), an
      // ATC-coded substance before a CBIP-only entry of the same brand; the words of a product are not read again.
      const candidates: { m: (typeof catalogs.medications)[number]; hit: string; at: number; len: number }[] = [];
      for (const m of catalogs.medications) {
        const names = [m.name, ...labelTerms(m.name), ...(m.brands ?? [])].filter((n) => fold(n).length >= 4);
        let at = -1;
        // A brand is a name, not a stem : « Medica » does not match « médical » (the DCI keeps the prefix match)
        const brands = new Set(m.brands ?? []);
        const find = (n: string) => {
          const ws = words(n), i = phraseAt(segWords, ws);
          if (i < 0 || !brands.has(n)) return i;
          return ws.every((w, j) => { const t = segWords[i + j]; return t === w || t === `${w}s` || /^\d+$/.test(t.slice(w.length)); }) ? i : -1;
        };
        const hit = names.find((n) => (at = find(n)) >= 0);
        if (!hit) continue;
        // Outside a treatment section, « sous insuline » or « pompe à insuline » names no product.
        if (line.section !== "treatment" && words(hit).length === 1 && GENERIC_DRUG_WORDS.has(fold(hit))) continue;
        // « Prolopa 125 » : the dosage is not more of the name
        candidates.push({ m, hit, at, len: words(hit).filter((w) => !/^\d/.test(w)).length });
      }
      candidates.sort((a, b) => b.len - a.len || Number(!!b.m.atc) - Number(!!a.m.atc));
      const taken: [number, number][] = [];
      for (const { m, hit, at, len } of candidates) {
        if (taken.some(([s, e]) => at < e && at + Math.max(1, len) > s) && !result.treatments.some((t) => t.id === m.id)) continue;
        taken.push([at, at + words(hit).length]);
        // Negated (« pas d'anticoagulant ») or past (« Xarelto arrêté ») treatments are left out.
        if (NEGATION.test(segWords.slice(Math.max(0, at - 4), at).join(" ")) || /\b(arrete|stoppe|interrompu|ancien traitement)\b/.test(f)) continue;
        // Taken for an episode of the past (« EP 2012 traitée par Sintrom 6 mois ») : kept apart, not a treatment now
        if (pastTreatment(f, segWords, at, line.section)) {
          if (!result.pastTreatments.some((t) => t.id === m.id) && !result.treatments.some((t) => t.id === m.id)) result.pastTreatments.push({ id: m.id, name: m.name, from: segment });
          matched = true;
          continue;
        }
        if (result.treatments.some((t) => t.id === m.id)) {
          matched = true;
          continue;
        }
        const dose = f.match(new RegExp(`${words(hit).slice(-1)[0]}\\w*\\s+(?:[a-z]+\\s+)?(\\d+(?:[.,]\\d+)?)\\s*(mg|g|µg|mcg|ui)\\b`)) ?? f.match(/(\d+(?:[.,]\d+)?)\s*(mg|g)\b/);
        let dailyDoseMg: number | undefined;
        if (dose && (dose[2] === "mg" || dose[2] === "g")) {
          const perTake = num(dose[1]) * (dose[2] === "g" ? 1000 : 1);
          const n = timesPerDay(f);
          dailyDoseMg = n ? Math.round(perTake * n * 100) / 100 : undefined;
          if (!n && line.section !== "treatment") dailyDoseMg = perTake;
        }
        const courseDays = courseDaysIn(f);
        result.treatments.push({ id: m.id, atc: m.atc, name: m.name, components: m.components, dailyDoseMg, from: segment, ...(courseDays ? { courseDays } : {}) });
        result.pastTreatments = result.pastTreatments.filter((t) => t.id !== m.id);
        matched = true;
      }
      if (line.section === "treatment") {
        // A brand misspelt or written abroad (« Nexium » for « Nexiam », « Sipralex » for « Sipralexa ») : the only
        // brand at one letter of the first word, or that this word begins (two letters missing at most).
        const first = segWords[0] ?? "";
        if (!matched && first.length >= 6 && /^[a-z]+$/.test(first)) {
          const near = new Map<string, (typeof catalogs.medications)[number]>();
          for (const m of catalogs.medications) {
            for (const n of [m.name, ...(m.brands ?? [])]) {
              const w = words(n)[0] ?? "";
              if (w.length < 6 || w === first) continue;
              if (distance(first, w, 1) <= 1 || (w.startsWith(first) && w.length - first.length <= 2) || (first.startsWith(w) && first.length - w.length <= 1)) near.set(m.atc || m.id, m);
            }
          }
          // « Bisoprolo » : le bisoprolol seul plutôt que ses associations
          const seuls = [...near.values()].filter((m) => !/[+/]/.test(m.name));
          if (near.size === 1 || seuls.length === 1) {
            const m = near.size === 1 ? [...near.values()][0] : seuls[0];
            const dose = f.match(/(\d+(?:[.,]\d+)?)\s*(mg|g)\b/);
            const n = timesPerDay(f);
            const perTake = dose ? num(dose[1]) * (dose[2] === "g" ? 1000 : 1) : undefined;
            result.treatments.push({ id: m.id, atc: m.atc, name: m.name, components: m.components, dailyDoseMg: perTake && n ? Math.round(perTake * n * 100) / 100 : undefined, from: segment, approximate: true });
            matched = true;
          }
        }
        if (!matched && segment.length > 2 && !/^(pas de|aucun|neant|0)\b/.test(f)) result.freeTreatments.push(segment);
        continue;
      }

      // Antecedents: catalogue labels and synonyms, with their qualifiers; negated and family ones apart.
      // The planned intervention is not a past one (« mastectomie prévue » is not an antecedent of mastectomy).
      const plannedLine = line === planned || line.section === "surgery" || /\b(prevue?|programmee?|en vue d|candidat a)\b/.test(fold(line.text));
      const plannedSegment = PLANNED_SEGMENT.test(f);
      const answeredNo = NEGATED_ANSWER.test(f);
      for (const c of catalogs.conditions) {
        if (plannedLine && c.system === "surgical") continue;
        let at = -1;
        const hit = [...labelTerms(c.label), ...(c.keywords ?? [])].find((k) => (at = keywordAt(segment, segWords, k)) >= 0);
        if (!hit) continue;
        matched = true;
        if ((plannedSegment && PROCEDURE_CONDITIONS.has(c.id)) || NOT_THIS[c.id]?.test(f) || (RECENT_ONLY.has(c.id) && oldTreatment(f))) continue;
        // « STEMI en 2014 » : the coronary disease it left, never an infarct < 3 months
        if (c.id === "recent_mi" && oldEvent(f)) {
          const cor = catalogs.conditions.find((x) => x.id === "coronary");
          if (cor && !result.conditions.some((x) => x.id === "coronary")) result.conditions.push({ id: "coronary", label: cor.label, qualifiers: [], from: segment });
          continue;
        }
        const before = segWords.slice(Math.max(0, at - 5), at).join(" ");
        if (SOUGHT_BEFORE.test(before)) { if (!result.ignored.includes(segment)) result.ignored.push(segment); continue; }
        const after = segWords.slice(at + Math.max(1, words(hit).length)).join(" ");
        const family = FAMILY.test(f) && c.id !== "malignant_hyperthermia";
        if (family) {
          if (!result.ignored.includes(segment)) result.ignored.push(segment);
          continue;
        }
        const qualifiers = QUALIFIER_WORDS.filter(([q, re]) => c.qualifiers?.[q] !== undefined && re.test(f)).map(([q]) => q);
        // A detail whose answer is named in the text: « GOLD 3 », « FA paroxystique », « SAOS sévère ».
        const details: Record<string, string> = {};
        for (const d of c.details ?? []) {
          if (d.kind !== "choice") continue;
          const opt = (d.options ?? []).find((o) => {
            const key = words(o.label.split(/[:(]/)[0]);
            return key.join("").length >= 4 && containsPhrase(segWords, key);
          });
          if (opt) details[d.id] = opt.code;
        }
        const entry = { id: c.id, label: c.label, qualifiers, from: segment, ...(Object.keys(details).length ? { details } : {}) };
        if (NEGATION.test(before + " ") || answeredNo || negatedBefore(segWords, at) || NORMAL_AFTER.test(after) || DENIED_AFTER.test(after) || (!after && DENIED_SIGN.test(segment))) {
          if (!result.negated.some((x) => x.id === c.id) && !result.conditions.some((x) => x.id === c.id)) result.negated.push(entry);
        } else if (!result.conditions.some((x) => x.id === c.id)) {
          result.conditions.push(entry);
          result.negated = result.negated.filter((x) => x.id !== c.id);
        }
      }

      // A past operation (a known procedure with a year, or anything in a surgical-history section).
      const pastSurgery = findSurgery(segment);
      if (inSurgical || (pastSurgery && /\b(19|20)\d{2}\b|\benfance\b|\bancien/.test(f))) {
        if (!result.surgicalHistory.includes(segment)) result.surgicalHistory.push(segment);
        continue;
      }
      if (matched || aboutSubstances(segment) || aboutValues(segment) || line.section === "habits" || line.section === "biology" || line.section === "exam" || line.section === "conclusion") continue;
      if (segment.length <= 1) continue;
      if (line.section === "history") result.history.push(segment);
      else result.unknown.push(segment);
    }
  }

  // « Insuffisance rénale terminale en hémodialyse » : not the « terminale, non dialysée » of the IRC.
  // Insulin-treated type 2 diabetes is « diabète insulinotraité » (one antecedent) ; Graves' disease treated and now
  // hypothyroid (« Basedow traitée par iode radioactif, hypothyroïdie séquellaire ») is a hypothyroidism
  const named = (id: string) => result.conditions.find((c) => c.id === id);
  if (named("diabetes_insulin")) result.conditions = result.conditions.filter((c) => c.id !== "diabetes_oral");
  // « syndrome anxio-dépressif » : la dépression (mot-clé) et l'anxiété
  const dep = named("depression");
  const anx = catalogs.conditions.find((c) => c.id === "anxiety");
  if (dep && anx && !named("anxiety") && /anxio ?-? ?depress/.test(fold(dep.from))) result.conditions.push({ id: "anxiety", label: anx.label, qualifiers: [], from: dep.from });
  const hypo = named("hypothyroidism"), hyper = named("hyperthyroidism");
  if (hypo && hyper && (hyper.from === hypo.from || /traitee? par|iode radioactif|irathérapie|iratherapie|thyroidectomie|sequellaire/.test(fold(hyper.from)))) result.conditions = result.conditions.filter((c) => c !== hyper);
  if (result.conditions.some((c) => c.id === "dialysis")) result.conditions = result.conditions.map((c) => (c.id === "ckd" ? { ...c, qualifiers: c.qualifiers.filter((q) => q !== "severe") } : c));
  // « Diabète insulinotraité » also reads as « diabète »: keep the more specific one.
  if (result.conditions.some((c) => c.id === "diabetes_insulin")) result.conditions = result.conditions.filter((c) => c.id !== "diabetes_oral");
  // Anaesthetic history said in the surgical history (« NVPO », « intubation difficile ») counts.
  return result;
}

export function isEmptyQuickEntry(r: QuickEntryResult): boolean {
  return (
    !r.conditions.length &&
    !r.negated.length &&
    !r.treatments.length &&
    !r.freeTreatments.length &&
    !r.allergies.length &&
    !r.noKnownAllergy &&
    !Object.keys(r.substances).length &&
    !r.values.length &&
    !Object.keys(r.exam).length &&
    !r.asa &&
    !r.mallampati &&
    !r.surgery &&
    !r.surgicalHistory.length &&
    !r.indication &&
    !r.history.length &&
    !r.unknown.length
  );
}

/** Keys of what is kept: « c:id », « n:id », « t:id », « ft:i », « a:i », « v:key », « s », « x », « asa », « mp », « surg », « sh », « h », « u », « nka », « sex ». */
export type QuickSelection = Set<string>;

/** Everything recognised is kept; leftovers of a pasted document are not (they go to the notes only if asked). */
export function selectAll(r: QuickEntryResult): QuickSelection {
  const keys = new Set<string>([
    ...r.conditions.map((c) => `c:${c.id}`),
    ...r.negated.map((c) => `n:${c.id}`),
    ...r.treatments.map((t) => `t:${t.id}`),
    ...r.freeTreatments.map((_, i) => `ft:${i}`),
    ...r.allergies.map((_, i) => `a:${i}`),
    ...r.values.map((v) => `v:${v.key}`),
    "s",
    "x",
    "asa",
    "mp",
    "surg",
    "sh",
    "ind",
    "h",
    "nka",
    "sex",
  ]);
  if (!r.document) keys.add("u");
  return keys;
}

/**
 * Why the patient takes an anticoagulant or an antiplatelet, when the antecedents say it without doubt : mechanical
 * valve, then AF (« FA / trouble du rythme » with an anticoagulant), then VTE ; a stent, then coronary disease, stroke,
 * arteriopathy. Nothing when none applies (primary prevention is never guessed).
 */
export function inferIndication(atc: string | undefined, conditions: { id: string; from?: string }[]): Indication | undefined {
  const has = (...ids: string[]) => conditions.some((c) => ids.includes(c.id));
  if (/^B01A[AEF]/.test(atc ?? "")) {
    if (has("mechanical_valve")) return "mechanical_valve";
    if (has("arrhythmia")) return "af";
    if (has("vte")) return "vte";
  }
  if (/^B01AC/.test(atc ?? "")) {
    if (has("coronary_stent")) return "coronary_stent";
    if (has("coronary", "recent_mi", "stable_angina", "cabg")) return "secondary_prevention_coronary";
    if (has("stroke", "tia")) return "secondary_prevention_stroke";
    if (has("pad")) return "peripheral_arterial_disease";
  }
  return undefined;
}

/** Adds what was recognised (and kept) to the consultation — an answer already given is never overwritten. */
export function applyQuickEntry(c: ConsultationState, r: QuickEntryResult, sel: QuickSelection = selectAll(r)): ConsultationState {
  const conditions = { ...c.conditions };
  for (const q of r.conditions.filter((x) => sel.has(`c:${x.id}`))) {
    conditions[q.id] = { ...conditions[q.id], present: true, ...Object.fromEntries(q.qualifiers.map((k) => [k, true])), ...(q.details ? { details: { ...q.details, ...conditions[q.id]?.details } } : {}) };
  }
  for (const q of r.negated.filter((x) => sel.has(`n:${x.id}`))) if (conditions[q.id] === undefined) conditions[q.id] = { present: false };

  const treatments = [...c.treatments];
  for (const t of r.treatments.filter((x) => sel.has(`t:${x.id}`))) {
    if (treatments.some((x) => (x.catalogId ?? x.atc) === t.id || (t.atc && x.atc === t.atc))) continue;
    const indication = inferIndication(t.atc, r.conditions.filter((x) => sel.has(`c:${x.id}`)));
    treatments.push({ id: crypto.randomUUID(), atc: t.atc, name: t.name, catalogId: t.id, dailyDoseMg: t.dailyDoseMg, ...(t.components?.length ? { components: t.components } : {}), ...(indication ? { indication } : {}) });
  }
  r.freeTreatments.forEach((name, i) => {
    if (sel.has(`ft:${i}`) && !treatments.some((x) => fold(x.name) === fold(name))) treatments.push({ id: crypto.randomUUID(), atc: "", name });
  });

  const p: ConsultationPatient = { ...c.patient };
  const allergyList = [...(p.allergyList ?? [])];
  r.allergies.forEach((a, i) => {
    if (!sel.has(`a:${i}`)) return;
    if (!allergyList.some((x) => (a.allergenId && x.allergenId === a.allergenId) || fold(x.label) === fold(a.label))) allergyList.push({ allergenId: a.allergenId, label: a.label, ...(a.reaction ? { reaction: a.reaction } : {}) });
  });
  p.allergyList = allergyList;
  p.noKnownAllergy = allergyList.length ? false : r.noKnownAllergy && sel.has("nka") ? true : p.noKnownAllergy;
  for (const v of r.values) if (sel.has(`v:${v.key}`) && p[v.key] === undefined) (p as Record<string, unknown>)[v.key] = v.value;
  if (r.sex && sel.has("sex") && !p.sex) p.sex = r.sex;
  if (sel.has("x") && Object.keys(r.exam).length) p.exam = { ...r.exam, ...p.exam };
  if (sel.has("h") && r.history.length) p.history = [p.history, ...r.history].filter(Boolean).join(" ; ");
  if (sel.has("u") && r.unknown.length) p.history = [p.history, ...r.unknown].filter(Boolean).join(" ; ");
  if (sel.has("sh") && r.surgicalHistory.length) p.surgicalHistory = [p.surgicalHistory, ...r.surgicalHistory].filter(Boolean).join(" ; ");

  const next: ConsultationState = { ...c, conditions, treatments, patient: p, substances: sel.has("s") ? { ...c.substances, ...r.substances } : c.substances };
  if (r.indication && sel.has("ind") && !c.surgery.indication?.trim()) next.surgery = { ...c.surgery, indication: r.indication };
  if (r.asa && sel.has("asa") && c.asa === undefined) next.asa = r.asa;
  if (r.mallampati && sel.has("mp") && c.mallampati === undefined) next.mallampati = r.mallampati;
  if (!sel.has("u") && sel.has("notes") && r.unknown.length) next.notes = [c.notes, ...r.unknown].filter(Boolean).join("\n");
  return next;
}

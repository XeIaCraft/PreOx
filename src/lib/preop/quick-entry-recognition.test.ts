import { describe, expect, it } from "vitest";
import { applyQuickEntry, parseQuickEntry } from "./quick-entry";
import { deduceConditions } from "./derive";
import { emptyConsultation, type ConsultationState } from "./dossier";
import { DEFAULT_CATALOGS } from "./catalog-defaults";

// Formulations relevées dans des consultations d'anesthésie (données fictives)
const lire = (t: string) => parseQuickEntry(t, DEFAULT_CATALOGS);
const ids = (t: string) => lire(t).conditions.map((c) => c.id);
const noms = (t: string) => lire(t).treatments.map((x) => x.name);

describe("saisie libre : ce qui n'est pas (encore) un antécédent", () => {
  it("leaves a planned procedure out, keeps the disease of the same line", () => {
    expect(ids("Antécédents\nRétrécissement aortique serré, TAVI prévue\nInsuffisance rénale terminale, greffe rénale en attente")).toEqual(["aortic_stenosis", "ckd"]);
    expect(ids("Antécédents\nGreffe rénale 2015\nPacemaker à discuter")).toEqual(["kidney_transplant"]);
  });
  it("reads a question answered no as a negation", () => {
    const r = lire("Antécédents\nSchizophrénie ? non\nDiabète : non\nAsthme");
    expect(r.conditions.map((c) => c.id)).toEqual(["asthma"]);
    expect(r.negated.map((c) => c.id)).toEqual(["psychosis", "diabetes_oral"]);
  });
  it("tells pulmonary or portal hypertension from HTA", () => {
    expect(ids("Antécédents\nHypertension artérielle pulmonaire")).toEqual(["pulmonary_hypertension"]);
    expect(ids("Antécédents\nCirrhose avec hypertension portale")).not.toContain("hypertension");
    expect(ids("Antécédents\nHypertension artérielle")).toEqual(["hypertension"]);
  });
  it("doesn't call a chemotherapy finished years ago recent", () => {
    expect(ids("Antécédents\nNéoplasie mammaire 2015, chimiothérapie terminée")).toEqual(["cancer"]);
    expect(ids("Antécédents\nLymphome, chimiothérapie en 2012")).not.toContain("chemotherapy");
    expect(ids("Antécédents\nNéoplasie du côlon sous chimiothérapie")).toContain("chemotherapy");
  });
});

describe("saisie libre : ce qui était manqué", () => {
  it("knows a coronary stent by its artery", () => {
    expect(ids("Antécédents\nCardiopathie ischémique, stent IVA 03/2025")).toEqual(["coronary", "coronary_stent"]);
    expect(ids("Antécédents\nstent coronaire actif")).toContain("coronary_stent");
  });
  it("knows anxiety written alone", () => {
    expect(ids("ATCD:\nAnxiété\nTrouble anxieux généralisé")).toEqual(["anxiety"]);
  });
  it("reads a brand misspelt or written abroad, marked approximate", () => {
    const r = lire("Traitement\nNexium 20 mg\nSipralex 10 mg\nPantomed 40 mg");
    expect(r.treatments.map((t) => [t.name, !!t.approximate])).toEqual([["Ésoméprazole", true], ["Escitalopram", true], ["Pantoprazole", false]]);
    expect(r.freeTreatments).toEqual([]);
    // La substance seule plutôt que ses associations (bisoprolol, pas bisoprolol + hydrochlorothiazide)
    expect(lire("Traitement\nBisoprolo 5 mg\nAtorvastatin 20").treatments.map((t) => [t.name, !!t.approximate])).toEqual([["Bisoprolol", true], ["Atorvastatine", true]]);
    // Pas de rapprochement hasardeux : un mot sans voisin unique reste libre
    expect(lire("Traitement\nKinésithérapie 2x/sem").treatments).toEqual([]);
  });
  it("counts a product once, the ATC-coded one", () => {
    const r = lire("Traitement\nProlopa 125 mg 3x/j");
    expect(r.treatments.map((t) => [t.name, t.atc])).toEqual([["Lévodopa + inhibiteur de la décarboxylase", "N04BA02"]]);
  });
  it("doesn't take « sous insuline » for a product", () => {
    expect(noms("Antécédents\nDiabète de type 1 sous pompe à insuline\nTraitement\nNovorapid pompe")).toEqual(["Insuline asparte"]);
  });
});

describe("saisie libre : rubriques d'un courrier", () => {
  it("ends the treatment section at the next rubric of the letter", () => {
    const r = lire("Traitement actuel :\nEliquis 5 mg 2x/j, Emconcor 2,5 mg\nÉchocardiographie : FEVG 45 %, insuffisance mitrale modérée\nECG : FA 78/min");
    expect(r.treatments.map((t) => t.name)).toEqual(["Apixaban", "Bisoprolol"]);
    expect(r.conditions.map((c) => c.id)).toContain("valve");
    expect(r.freeTreatments).toEqual([]);
  });
});

describe("saisie libre : traitements d'un épisode passé", () => {
  const actuels = (t: string) => lire(t).treatments.map((x) => x.name);
  const passes = (t: string) => lire(t).pastTreatments.map((x) => x.name);
  it("leaves out the treatment of an old acute episode, keeps it apart", () => {
    const t = "Antécédents\nEP 2012 traitée par Sintrom pendant 6 mois\nPneumonie il y a 10 ans sous Augmentin\nPhlébite 2015 Xarelto 3 mois";
    expect(actuels(t)).toEqual([]);
    expect(passes(t)).toEqual(["Acénocoumarol", "Amoxicilline + acide clavulanique", "Rivaroxaban"].map((n) => expect.stringMatching(new RegExp(n.split(" ")[0], "i"))));
  });
  it("keeps what is taken now : « sous », « depuis », an interval, the treatment section", () => {
    expect(actuels("Antécédents\nAVC 2018 sous Asaflow\nFA depuis 2019, Eliquis 5 mg 2x/j\nOstéoporose sous Prolia 1x/6 mois\nHTA traitée par Coversyl")).toEqual(
      ["Acide acétylsalicylique", "Apixaban", "Dénosumab", "Périndopril"]);
    expect(actuels("Traitement\nEliquis 5 mg 2x/j\nSintrom 2010-2012")).toEqual(["Apixaban"]);
  });
  it("« X remplacé par Y » : Y now, X past", () => {
    const r = lire("Antécédents\nFA, Sintrom remplacé par Eliquis");
    expect([r.treatments.map((x) => x.name), r.pastTreatments.map((x) => x.name)]).toEqual([["Apixaban"], [expect.stringMatching(/coumarol/i)]]);
  });
  it("reads « Traitement de sortie : » as a treatment list, keeps the course length", () => {
    const r = lire("Motif : pneumonie\nTraitement de sortie :\nAugmentin 875 mg 3x/j pendant 7 jours\nCoversyl 5 mg\nPhlébite il y a 3 ans");
    expect(r.treatments.map((x) => [x.name.split(" ")[0], x.courseDays])).toEqual([["Amoxicilline", 7], ["Périndopril", undefined]]);
    expect(r.pastTreatments).toEqual([]);
  });
  it("notes how long a course lasts in the treatment section", () => {
    expect(lire("Traitement\nAugmentin 875 mg 3x/j x 7 jours\nClexane 40 mg pendant 4 semaines\nProlia 1x/6 mois").treatments.map((x) => [x.name.split(" ")[0], x.courseDays])).toEqual(
      [["Amoxicilline", 7], ["Énoxaparine", 28], ["Dénosumab", undefined]]);
  });
});

describe("saisie libre : indication de l'anticoagulant ou de l'antiagrégant", () => {
  const indications = (t: string) => applyQuickEntry(emptyConsultation(), lire(t)).treatments.map((x) => [x.name, x.indication]);
  it("takes it from the antecedents when they say it without doubt", () => {
    expect(indications("Antécédents\nFA permanente\nEP 2019\nTraitement\nEliquis 5 mg 2x/j")).toEqual([["Apixaban", "af"]]);
    expect(indications("Antécédents\nValve mécanique aortique\nFA\nTraitement\nSintrom")).toEqual([[expect.stringMatching(/coumarol/i), "mechanical_valve"]]);
    expect(indications("Antécédents\nStent IVA 03/2026\nAVC 2015\nTraitement\nAsaflow 80 mg\nBrilique 90 mg 2x/j")).toEqual([[expect.stringMatching(/acétylsalicylique/i), "coronary_stent"], ["Ticagrélor", "coronary_stent"]]);
  });
  it("does not guess primary prevention", () => {
    expect(indications("Antécédents\nHTA\nDiabète type 2\nTraitement\nAsaflow 80 mg")).toEqual([[expect.stringMatching(/acétylsalicylique/i), undefined]]);
  });
});

describe("saisie libre : habitudes", () => {
  it("reads pack-years written UPA", () => {
    expect(lire("Antécédents : BPCO (ex-tabagique 45 UPA, sevré 2015)").substances).toMatchObject({ tobacco: "former", packYears: 45 });
  });
});

describe("saisie libre : allergies", () => {
  it("reads « nc », « / » and « - » as no allergy", () => {
    for (const a of ["nc", "/", "-", "RAS", "NKA"]) {
      const r = lire(`Allergies\n${a}`);
      expect([r.noKnownAllergy, r.allergies.length], a).toEqual([true, 0]);
    }
  });
  it("keeps the reaction, not the abbreviation of the allergen", () => {
    expect(lire("Allergies\nIode (PCI) : rash").allergies).toMatchObject([{ allergenId: expect.any(String), reaction: "rash" }]);
    expect(lire("Allergies : pénicilline (urticaire)").allergies).toMatchObject([{ allergenId: "betalactams", reaction: "urticaire" }]);
  });
});

describe("déductions tirées des traitements, selon le contexte", () => {
  const avec = (conditions: ConsultationState["conditions"], treatments: { atc: string; name: string }[]): ConsultationState => ({
    ...emptyConsultation(), conditions, treatments: treatments.map((t, i) => ({ id: `t${i}`, ...t })),
  });
  const codes = (c: ConsultationState) => deduceConditions(c, DEFAULT_CATALOGS).map((d) => d.code);
  it("an SGLT2 inhibitor in heart failure is not diabetes", () => {
    expect(codes(avec({ heart_failure: { present: true } }, [{ atc: "A10BK01", name: "Dapagliflozine" }]))).not.toContain("diabetes_oral");
    expect(codes(avec({}, [{ atc: "A10BK01", name: "Dapagliflozine" }]))).toContain("diabetes_oral");
    expect(codes(avec({ heart_failure: { present: true } }, [{ atc: "A10BK01", name: "Dapagliflozine" }, { atc: "A10BA02", name: "Metformine" }]))).toContain("diabetes_oral");
  });
  it("an inhaled bronchodilator in COPD is not asthma", () => {
    expect(codes(avec({ copd: { present: true } }, [{ atc: "R03AK07", name: "Budésonide + formotérol" }]))).not.toContain("asthma");
    expect(codes(avec({}, [{ atc: "R03AK07", name: "Budésonide + formotérol" }]))).toContain("asthma");
  });
  it("levothyroxine with hypothyroidism named adds no generic dysthyroidism", () => {
    expect(codes(avec({ hypothyroidism: { present: true } }, [{ atc: "H03AA01", name: "Lévothyroxine" }]))).not.toContain("thyroid");
  });
});

describe("saisie libre : corpus difficile (posologies, marques anciennes, formulations)", () => {
  const ids = (t: string) => lire(t).conditions.map((c) => c.id);
  const noms = (t: string) => lire(t).treatments.map((x) => x.name);
  it("a brand is a whole word : « Medica » is not « médical »", () => {
    expect(noms("Antécédents : aucun antécédent médical notable.\nPas de traitement.")).toEqual([]);
  });
  it("reads old or foreign brand names still written", () => {
    expect(noms("Traitement\nDiamicron 30 mg 1-0-0\nOmnic 0,4 mg\nMimpara 30 mg\nOne-Alpha 0,25 µg\nAranesp 40 µg/semaine")).toEqual(["Gliclazide", "Tamsulosine", "Cinacalcet", "Alfacalcidol", "Darbépoétine alfa"]);
  });
  it("insulin-requiring type 2 diabetes is one insulin-treated diabetes", () => {
    expect(ids("ATCD\nDiabète type 2 insulinorequérant")).toEqual(["diabetes_insulin"]);
  });
  it("« syndrome anxio-dépressif » : depression and anxiety", () => {
    expect(ids("Antécédents :\nSyndrome anxio-dépressif").sort()).toEqual(["anxiety", "depression"]);
  });
  it("Graves' disease treated, now hypothyroid : a hypothyroidism, and the radioiodine is no treatment", () => {
    const r = lire("Antécédents :\nMaladie de Basedow traitée par iode radioactif, hypothyroïdie séquellaire\nTraitement :\nEuthyrox 100 µg");
    expect([r.conditions.map((c) => c.id), r.treatments.map((x) => x.name)]).toEqual([["hypothyroidism"], ["Lévothyroxine"]]);
  });
});

describe("saisie libre : diabète non insuliné", () => {
  it.each(["Diabète de type 2 non insulinorequérant", "DT2 non insulino-traité", "Diabète, pas sous insuline", "Diabète non insulinodépendant"])("%s : diabète sans insuline", (t) => {
    expect(lire(`Antécédents :\n${t}`).conditions.map((c) => c.id)).toEqual(["diabetes_oral"]);
  });
});

describe("saisie libre : ce qui est écrit, pas un raccourci", () => {
  it("a peripheral stent is not coronary", () => {
    expect(ids("Antécédents :\nStenting fémoral iliaque gauche\nAngioplastie carotide droite")).toEqual([]);
    expect(ids("Antécédents :\nStent IVA 2019").sort()).toEqual(["coronary", "coronary_stent"]);
  });
  it("« PAC » : a port when it is put in, a bypass otherwise", () => {
    expect(ids("Antécédents :\nMise en place de PAC")).toEqual(["central_line"]);
    expect(ids("Antécédents :\nPAC 2015")).toEqual(["cabg"]);
    expect(ids("Antécédents :\nTriple pontage 2015")).toEqual(["cabg"]);
  });
  it("an address or a capital « DES » is no stent", () => {
    expect(ids("Envoi\nRUE DES ACACIAS 12\n1000 VILLE")).toEqual([]);
  });
  it("hyperuricaemia is not gout", () => {
    expect(ids("Antécédents :\nHyperuricémie")).toEqual([]);
    expect(ids("Antécédents :\nCrise de goutte 2022")).toEqual(["gout"]);
  });
  it("a test, a screening or a suspicion is not a diagnosis", () => {
    expect(ids("Antécédents :\nTest hypotension orthostatique\nDépistage du SAOS\nSuspicion d'angor")).toEqual([]);
  });
  it("« Tabac » alone (a form label left blank) is not a smoker", () => {
    expect(lire("Mode de vie\nTabac\nAlcool").substances.tobacco).toBeUndefined();
    expect(lire("Tabac : 20 PA").substances.tobacco).toBe("current");
    expect(lire("Patient tabagique").substances.tobacco).toBe("current");
    expect(lire("Tabac\nNon").substances.tobacco).toBe("never");
  });
});

describe("saisie libre : la prostate n'est pas un adénome", () => {
  it("a prostate cancer or its surgery is no benign hypertrophy", () => {
    expect(ids("Antécédents :\nAdénocarcinome de la prostate 2018\nProstatectomie radicale")).not.toContain("urinary_retention");
    expect(ids("Antécédents :\nHypertrophie de la prostate")).toEqual(["urinary_retention"]);
    expect(ids("Antécédents :\nHBP")).toEqual(["urinary_retention"]);
    expect(ids("Antécédents :\nHypertrophie bénigne de prostate")).toEqual(["urinary_retention"]);
  });
});

describe("tabac : la réponse du formulaire, telle qu'écrite", () => {
  it.each([
    ["Mode de vie\nFumeur\nNon\nAlcool\nNon", "never"],
    ["Fumeur : Non", "never"],
    ["Fumeur -", "never"],
    ["Mode de vie :\npas de Témoin de Jéhovah\npas de Fumeur", "never"],
    ["Fumeur\nOui", "current"],
    ["Fumeur : oui 20 PA", "current"],
    ["Patient fumeur", "current"],
    ["fume 10 cigarettes/j", "current"],
    ["Ancien fumeur", "former"],
    ["Fumeur\nAlcool\nNon", undefined],
    ["Tabac", undefined],
  ])("%j", (t, attendu) => { expect(lire(t).substances.tobacco).toBe(attendu); });
});

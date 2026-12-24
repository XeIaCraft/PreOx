import { describe, expect, it } from "vitest";
import { DEFAULT_CATALOGS } from "./catalog-defaults";
import { parseQuickEntry } from "./quick-entry";
import { searchSurgeries } from "./surgery-search";

const ids = (t: string) => parseQuickEntry(t, DEFAULT_CATALOGS).conditions.map((c) => c.id).sort();

// Textes FICTIFS : une échographie, un ECG, un SCA ancien, des sigles de compte rendu
describe("lecture fiable : ce qui est dit normal, ancien ou technique n'est pas un antécédent", () => {
  it("« sans particularité », « pas de signe indirect de » (même mal tapé), « normal » : négations", () => {
    expect(ids("Valve aortique: sans particularité.\nValve mitrale: sans particularité.")).toEqual([]);
    expect(ids("Pas d esigne indirect d'HTP.")).toEqual([]);
    expect(ids("Pas de signe indirect d'HTP")).toEqual([]);
    expect(ids("Absence d'argument objectif pour une coronaropathie")).toEqual([]);
    // Une vraie valvulopathie reste lue
    expect(ids("Insuffisance mitrale modérée")).toEqual(["valve"]);
    expect(ids("HTAP sévère")).toContain("pulmonary_hypertension");
  });

  it("un infarctus daté d'années : une coronaropathie, pas un infarctus < 3 mois", () => {
    expect(ids("Syndrome coronarien aigu de type STEMI inférieur en 2015 traité par angioplastie")).toContain("coronary");
    expect(ids("Syndrome coronarien aigu de type STEMI inférieur en 2015 traité par angioplastie")).not.toContain("recent_mi");
    expect(ids("* 2015: Syndrome coronarien aigu de type STEMI inférieur")).not.toContain("recent_mi");
    expect(ids("SCA récent il y a 3 semaines")).toContain("recent_mi");
  });

  it("ECG, saturation, frottis, « interprété par » : pas des maladies", () => {
    expect(ids("PR 160 ms QRS 90 ms QT/QTc 400/430 ms")).toEqual([]);
    expect(ids("Intervalle QT normal")).toEqual([]);
    expect(ids("ECG : rythme sinusal, intervalle PR normal, QT normal")).toEqual([]);
    expect(ids("O2 2 L/min si SpO2 < 92 %")).toEqual([]);
    expect(ids("Frottis COVID négatif")).toEqual([]);
    expect(ids("Interprété par Dr Fictif")).toEqual([]);
    // Les vraies
    expect(ids("QT long congénital")).toEqual(["long_qt"]);
    expect(ids("Oxygène à domicile 2 L/min")).toEqual(["home_o2"]);
    expect(ids("Ne parle pas français, interprète nécessaire")).toEqual(["interpreter"]);
    expect(ids("ATCD : PR sous méthotrexate")).toContain("rheumatoid");
    expect(ids("COVID en 2021")).toEqual([]);
  });

  it("« VIDANGE HEMATOME » : une intervention connue", () => {
    expect(searchSurgeries(DEFAULT_CATALOGS.surgeries, "VIDANGE HEMATOME")[0]?.name).toMatch(/hématome/i);
  });
});

// Anamnèse d'une consultation (revue des systèmes, textes FICTIFS) : la réponse écrite juste après le symptôme
describe("lecture fiable : « angor neg », « dyspnée - », « HTA non »", () => {
  it("la réponse négative après le mot : pas un antécédent", () => {
    for (const t of ["angor neg", "Angor nég.", "Cardio : angor neg, dyspnée neg, palpitations neg", "angor -", "Angor (-)", "syncope 0", "HTA non", "Dyspnée : nég", "Angor Ø"])
      expect(ids(t), t).toEqual([]);
  });
  it("ce qui n'est pas une négation reste lu", () => {
    expect(ids("Diabète non insulinodépendant")).toContain("diabetes_oral");
    expect(ids("HTA non traitée")).toContain("hypertension");
    expect(ids("Angor d'effort")).toContain("coronary");
    expect(ids("HTA - diabète de type 2")).toEqual(expect.arrayContaining(["hypertension"]));
  });
});

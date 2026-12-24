import { describe, expect, it } from "vitest";
import { DEFAULT_CATALOGS } from "./catalog-defaults";
import { GUIDELINES } from "./guideline-refs";
import { matchProtocol, type Protocol } from "./protocols";
import { REFERENCE_PROTOCOLS } from "./reference-protocols";
import { techniqueAdvice, type TechniquePatient } from "./technique";

const protocols: Protocol[] = REFERENCE_PROTOCOLS.map((p) => ({ ...p, created_at: "", updated_at: "" }));
const surgeries = DEFAULT_CATALOGS.surgeries;
const advice = (re: RegExp, p: Partial<TechniquePatient> = {}) => {
  const s = surgeries.find((x) => re.test(x.name));
  if (!s) throw new Error(`no surgery ${re}`);
  return techniqueAdvice(s, { conditions: new Set(), treatments: [], ...p }, matchProtocol(protocols, { name: s.name, category: s.category, catalogId: s.id }, "", surgeries));
};
const t = (atc: string, name: string) => ({ id: name, atc, name });

describe("anaesthesia technique: evidence and patient", () => {
  it("hip fracture: spinal or general equivalent (REGAIN, RAGA), nerve block from admission (Cochrane)", () => {
    const a = advice(/fracture du col du fémur/i, { age: 84 });
    expect(a.options.map((o) => o.mode)).toEqual(expect.arrayContaining(["general", "neuraxial"]));
    expect(a.options.filter((o) => o.mode === "general" || o.mode === "neuraxial").every((o) => o.level === "possible")).toBe(true);
    expect(a.evidence.flatMap((e) => e.refs)).toEqual(["regain2021", "raga2022", "hipBlocks2020"]);
    expect(a.patient.some((n) => n.refs.includes("delirium2023"))).toBe(true);
  });

  it("antithrombotics: neuraxial after the delay when scheduled, with caution in an emergency; aspirin alone is not one", () => {
    const a = advice(/prothèse totale de genou/i, { treatments: [t("B01AF01", "Rivaroxaban")] });
    const n = a.options.find((o) => o.mode === "neuraxial")!;
    expect(n.level).not.toBe("caution");
    expect(n.why).toEqual(["Rivaroxaban : après le délai d'arrêt avant une ponction (voir Traitements)"]);
    expect(a.patient.map((x) => x.level)).toEqual(["medium"]);
    const u = advice(/prothèse totale de genou/i, { treatments: [t("B01AF01", "Rivaroxaban")], emergency: true }).options.find((o) => o.mode === "neuraxial")!;
    expect([u.level, u.refs]).toEqual(["caution", ["alrEsaic2022"]]);
    expect(advice(/prothèse totale de genou/i, { treatments: [t("B01AC06", "Acide acétylsalicylique")] }).patient).toEqual([]);
    expect(a.prospect?.title).toBe("Prothèse totale de genou");
  });

  it("airway: laparoscopy → intubation; GLP-1 agonist and emergency → rapid sequence", () => {
    const lap = advice(/cholécystectomie cœlioscopique/i);
    expect(lap.airway?.device).toBe("Intubation (IOT)");
    const glp = advice(/arthroscopie du genou/i, { treatments: [t("A10BJ06", "Sémaglutide")], emergency: true });
    expect(glp.airway).toMatchObject({ device: "Intubation (IOT)", rsi: true });
    expect(glp.airway!.refs).toEqual(expect.arrayContaining(["glp1_2024", "nap4"]));
  });

  it("COPD and shoulder: no interscalene block; sleep apnoea: regional, capnography", () => {
    // Shoulder arthroscopy: general anaesthesia with a block, not a regional anaesthesia alone
    const a = advice(/arthroscopie de l'épaule/i, { conditions: new Set(["copd"]), stopBang: 6 });
    expect(a.patient.map((n) => n.refs[0])).toEqual(["osaAsa2014", "phrenic2017"]);
    // Knee prosthesis: spinal possible, COPD favours it
    expect(advice(/prothèse totale de genou/i, { conditions: new Set(["copd"]) }).patient.map((n) => n.refs[0])).toEqual(["copdRegional2015"]);
  });

  it("open inguinal hernia after 65: local anaesthesia, general rather than spinal (HerniaSurge)", () => {
    const a = advice(/cure de hernie inguinale/i, { age: 72 });
    expect(a.evidence[0].refs).toEqual(["herniaSurge2018"]);
  });

  it("every reference exists; unknown procedure: no technique, only the patient", () => {
    const a = advice(/fracture du col du fémur/i, { age: 84, conditions: new Set(["malignant_hyperthermia", "osa"]), apfel: 3 });
    for (const r of [...a.evidence, ...a.patient].flatMap((n) => n.refs)) expect(r in GUIDELINES).toBe(true);
    const u = techniqueAdvice(undefined, { conditions: new Set(["osa"]), treatments: [] });
    expect(u.options).toEqual([]);
    expect(u.airway).toBeNull();
    expect(u.patient).toHaveLength(1);
  });
});

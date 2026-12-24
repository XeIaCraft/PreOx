import { describe, expect, it } from "vitest";
import { SURGERY_CATALOG } from "@/lib/preop/surgeries";
import type { SurgeryItem } from "@/lib/preop/catalog";
import { parseConsultation, parsePastedConsultations } from "@/lib/preop/case-sheet/parse";
import { applyMutations } from "./logic";
import { casesFromEasypm, easypmPreview, isEasypmText, isoOf } from "./easypm";
import { emptyCarnetData, type CarnetCase, type CarnetStage, type CarnetSupervisor } from "./types";
import { ROW_SCHEMAS } from "./schemas";
import { upgradeRow } from "./compat";

// What EasyPM copies from MODOP (« 📋 Salle »): invented patients, one block each.
const COPY = `EasyPM · MODOP · Salle K2 · 23/12/2026
FICTIF, Jeanne
Sexe : F
Age : 68 ans
Date de l'intervention : 23/12/2026
Intitulé de l'intervention : Prothèse totale de hanche gauche
Mode d'admission : Classique (hospitalisé)
Sénior : Hecquet
Salle : K2

Avis Anesth Pré-opératoire
Intitulé intervention : PTH droite
Date de l'intervention : 20/01/2027
Antécédents :
HTA
Allergies :
Pénicilline (urticaire)
Type d'anesthésie prévue : Rachianesthésie
---
EasyPM · MODOP · Salle K2 · 23/12/2026
EXEMPLE, Paul
Age : 3 ans
Date de l'intervention : 23/12/2026
Intitulé de l'intervention : Amygdalectomie
Sénior : Hecquet
Salle : K2
`;

const stage: CarnetStage = { id: "s1", hospital: "CHU", city: "", sector: "Anesthésie – bloc opératoire", coordinator_id: null, supervisor_id: null, training_year: 2, start_date: "2026-10-01", end_date: null, created_at: "2026-10-01T00:00:00Z" };
const hecquet: CarnetSupervisor = { id: "sup-h", last_name: "Hecquet", first_name: "Marie", role: "", usual_hospital: "", archived: false, created_at: "2026-10-01T00:00:00Z" };
const data = { ...emptyCarnetData(), stages: [stage], supervisors: [hecquet] };
let n = 0;
const now = () => `2026-12-23T18:00:0${n++}Z`;

describe("copie EasyPM (MODOP) : feuille de jour", () => {
  it("est reconnue et coupée par patient", () => {
    expect(isEasypmText(COPY)).toBe(true);
    expect(isEasypmText("DUPONT, Jean\nNé le 01/01/1960")).toBe(false);
    expect(parsePastedConsultations(COPY)).toHaveLength(2);
  });

  it("garde l'intervention, la date et le séjour de MODOP, pas ceux de la consultation", () => {
    const c = parseConsultation(COPY.split("---")[0]);
    expect(c.fromEasypm).toBe(true);
    expect(c.initials).toBe("FJ");
    expect(c.sex).toBe("F");
    expect(c.age).toBe(68);
    expect(c.surgery).toBe("Prothèse totale de hanche gauche");
    expect(c.plannedDate).toBe("23/12/2026");
    expect(c.admission).toBe("Hospit.");
    expect(c.supervisor).toBe("Hecquet");
    expect(c.room).toBe("K2");
    expect(c.allergies).toEqual(["Pénicilline (urticaire)"]);
    expect(c.history).toEqual(["HTA"]);
    expect(c.mode).toBe("neuraxial");
    // EasyPM's own line is not printed on the sheet
    expect(c.other.join(" ")).not.toMatch(/EasyPM/);
  });
});

describe("copie EasyPM (MODOP) : carnet de stage", () => {
  const catalog = SURGERY_CATALOG as SurgeryItem[];

  it("enregistre chaque patient comme un cas fait, sénior, catégorie et technique remplis", () => {
    const r = casesFromEasypm(COPY, data, catalog, [], now);
    expect(r.skipped).toEqual([]);
    expect(r.unknownSupervisors).toEqual([]);
    expect(r.added).toHaveLength(2);
    const [hanche, amygdales] = r.added;
    expect(hanche).toMatchObject({ stage_id: "s1", case_date: "2026-12-23", patient_initials: "FJ", operation: "Prothèse totale de hanche gauche", operation_category: "K", planned: false, off_record: false, tutor_id: "sup-h", pediatric_under_4: false });
    expect(hanche.regional_types).toEqual(["rachianesthesie"]);
    expect(hanche.general_anesthesia).toBe(false);
    expect(amygdales).toMatchObject({ patient_initials: "EP", operation_category: "C", pediatric_under_4: true, general_anesthesia: true, tutor_id: "sup-h" });
  });

  it("ne double pas un cas déjà là, et confirme celui préparé dans Préop", () => {
    const first = casesFromEasypm(COPY, data, catalog, [], now);
    const after = applyMutations({ ...data, cases: [] }, first.mutations);
    const again = casesFromEasypm(COPY, after, catalog, [], now);
    expect(again.added).toHaveLength(0);
    expect(again.skipped.map((s) => s.reason)).toEqual(["déjà dans le carnet", "déjà dans le carnet"]);

    const planned = { ...first.added[0], id: "prep", planned: true, tutor_id: null } as CarnetCase;
    const withPlanned = casesFromEasypm(COPY, data, catalog, [planned], now);
    expect(withPlanned.confirmed).toEqual([{ id: "prep", before: { planned: true, tutor_id: null } }]);
    expect(withPlanned.added).toHaveLength(1);
    expect(withPlanned.mutations[0]).toMatchObject({ collection: "cases", rowId: "prep", patch: { planned: false, tutor_id: "sup-h" } });
  });

  it("sénior remplacé : celui choisi dans EasyPM ; inconnu du carnet : signalé, à choisir", () => {
    const other: CarnetSupervisor = { ...hecquet, id: "sup-l", last_name: "Lambert", first_name: "Luc" };
    const swapped = COPY.replace(/Sénior : Hecquet/g, "Sénior : Dr Lambert");
    expect(casesFromEasypm(swapped, { ...data, supervisors: [hecquet, other] }, catalog, [], now).added.every((c) => c.tutor_id === "sup-l")).toBe(true);
    const unknown = casesFromEasypm(COPY.replace(/Sénior : Hecquet/g, "Sénior : Zorro"), data, catalog, [], now);
    expect(unknown.unknownSupervisors).toEqual(["Zorro"]);
    expect(unknown.added.every((c) => c.tutor_id === null)).toBe(true);
  });

  it("sénior demandé à l'import : proposé pour tous, exceptions patient par patient", () => {
    const other: CarnetSupervisor = { ...hecquet, id: "sup-l", last_name: "Lambert", first_name: "Luc" };
    const d2 = { ...data, supervisors: [hecquet, other] };
    // La copie nomme Hecquet : proposé pour tous
    const preview = easypmPreview(COPY, d2);
    expect(preview.suggestedTutor).toBe("sup-h");
    expect(preview.patients.map((p) => [p.index, p.initials, p.date, p.room, p.hintedId, p.skip])).toEqual([
      [0, "FJ", "2026-12-23", "K2", "sup-h", null],
      [1, "EP", "2026-12-23", "K2", "sup-h", null],
    ]);
    // Sans sénior dans la copie (autre jour que celui du Sheet) : le dernier utilisé sur ce stage
    const sansSenior = COPY.replace(/Sénior : Hecquet\n/g, "");
    const past = { ...d2, cases: [{ id: "old", stage_id: "s1", case_date: "2026-12-20", tutor_id: "sup-l", planned: false, created_at: "2026-12-20T10:00:00Z" } as CarnetCase] };
    expect(easypmPreview(sansSenior, past).suggestedTutor).toBe("sup-l");
    expect(easypmPreview(sansSenior, d2).suggestedTutor).toBe(null);
    // Choix fait à l'import : Lambert pour tous sauf l'amygdalectomie (Hecquet) ; il prime sur la copie
    const r = casesFromEasypm(COPY, d2, catalog, [], now, ["sup-l", "sup-h"]);
    expect(r.added.map((c) => c.tutor_id)).toEqual(["sup-l", "sup-h"]);
    expect(r.unknownSupervisors).toEqual([]);
    // Sénior inconnu dans la copie, choisi à l'import : rien à signaler
    const chosen = casesFromEasypm(COPY.replace(/Sénior : Hecquet/g, "Sénior : Zorro"), d2, catalog, [], now, ["sup-l", "sup-l"]);
    expect(chosen.unknownSupervisors).toEqual([]);
    expect(chosen.added.every((c) => c.tutor_id === "sup-l")).toBe(true);
    // Préparé dans Préop avec un autre tuteur : le choix de l'import le remplace
    const planned = { ...r.added[0], id: "prep", planned: true, tutor_id: "sup-h" } as CarnetCase;
    const confirmed = casesFromEasypm(COPY, d2, catalog, [planned], now, ["sup-l", "sup-l"]);
    expect(confirmed.mutations[0]).toMatchObject({ rowId: "prep", patch: { planned: false, tutor_id: "sup-l" } });
  });

  it("protocole d'anesthésie du jour (CARE, lu par EasyPM) : technique, ALR, actes et gestes remplis tels que faits", () => {
    const record = (lines: string) => `EasyPM · MODOP · Salle K3 · 22/12/2026
FICTIF, Luc
Sexe : M
Age : 45 ans
Date de l'intervention : 22/12/2026
Intitulé de l'intervention : Ostéosynthèse cheville
Sénior : Hecquet
${lines}

Type d'anesthésie souhaitée : Rachianesthésie
`;
    const ag = parseConsultation(record("Protocole d'anesthésie : Anesthésie Générale (AG) int\nActes d'anesthésie : Induction IV ; Masque facial ; Intubation nasotrachéale ; VVP ; Extubation en salle ; Halogéné ; Cormack I"));
    expect(ag.protocol).toBe("Anesthésie Générale (AG) int");
    expect(ag.acts).toContain("Intubation nasotrachéale");
    expect(ag.other.join(" ") + ag.history.join(" ")).not.toMatch(/Protocole|Actes|Intubation/);
    expect(easypmPreview(record("Protocole d'anesthésie : Anesthésie Générale (AG) int\nActes d'anesthésie : Induction IV ; Masque facial ; Intubation nasotrachéale ; VVP ; Halogéné ; Cormack I"), data).patients[0].done).toBe(
      "AG · Masque facial · Intubation nasotrachéale · Halogéné"
    );
    let r = casesFromEasypm(record("Protocole d'anesthésie : Anesthésie Générale (AG) int\nActes d'anesthésie : Induction IV ; Masque facial ; Intubation nasotrachéale ; VVP ; Extubation en salle ; Halogéné ; Cormack I"), data, catalog, [], now);
    // Ce qui a été fait (le protocole), pas ce que la consultation souhaitait (rachi)
    expect(r.added[0]).toMatchObject({ general_anesthesia: true, regional_types: [], technical_acts: [] });
    expect(r.added[0].details.procedures).toEqual(["induction_iv", "masque_facial", "int_nasotracheale", "vvp", "extubation_salle", "entretien_halogene"]);
    r = casesFromEasypm(record("Protocole d'anesthésie : Rachianesthésie\nActes d'anesthésie : Rachianesthésie ; Échoguidage ; Bloc poplité ; Bloc TAP ; Sédation ; VVP"), data, catalog, [], now);
    // La sédation se code « AG / sédation » (même code qu'une AG), avec la rachi et les blocs
    expect(r.added[0]).toMatchObject({ general_anesthesia: true, regional_types: ["rachianesthesie", "membre_inferieur", "autre_alr"], technical_acts: ["echo_alr"], other_labels: { autre_alr: "TAP" } });
    expect(r.added[0].details.procedures).toEqual(["alr_echo", "sedation", "vvp", "alr_single_shot"]);
    r = casesFromEasypm(record("Actes d'anesthésie : Induction IV ; Vidéolaryngoscope ; Intubation orotrachéale ; Cathéter artériel ; Voie centrale ; Échoguidage ; Cormack III"), data, catalog, [], now);
    expect(r.added[0]).toMatchObject({ general_anesthesia: true, technical_acts: ["voie_centrale", "echo_vasculaire", "videolaryngoscope"] });
    // Préparé dans Préop : confirmé avec ce qui a été fait (annulable : l'avant est gardé)
    const prepared: CarnetCase = { ...r.added[0], id: "p1", planned: true, general_anesthesia: false, regional_types: ["rachianesthesie"], technical_acts: [], details: { drugs: [] } };
    r = casesFromEasypm(record("Protocole d'anesthésie : Anesthésie Générale (AG)\nActes d'anesthésie : Masque laryngé"), data, catalog, [prepared], now);
    expect(r.added).toHaveLength(0);
    const patched = applyMutations({ ...data, cases: [prepared] }, r.mutations).cases[0];
    expect(patched).toMatchObject({ planned: false, general_anesthesia: true, regional_types: [], details: { drugs: [], procedures: ["masque_larynge"] } });
    expect(r.confirmed[0].before).toMatchObject({ planned: true, general_anesthesia: false, regional_types: ["rachianesthesie"] });
  });

  it("double vérification : protocole d'anesthésie et consignes post-op du jour", () => {
    const copy = (lines: string) => `EasyPM · MODOP · Salle K4 · 21/12/2026
FICTIF, Nina
Sexe : F
Age : 60 ans
Date de l'intervention : 21/12/2026
Intitulé de l'intervention : Prothèse totale de genou droit
Sénior : Hecquet
${lines}
`;
    const ag = "Protocole d'anesthésie : Anesthésie Générale (AG)\nActes d'anesthésie : Induction IV ; Masque laryngé ; Bloc fémoral ; Échoguidage";
    // La ligne des consignes est lue dans le bloc EasyPM, jamais comme une ligne de la feuille
    const c = parseConsultation(copy(`${ag}\nConsignes post-op : AG`));
    expect(c.postOp).toEqual(["AG"]);
    expect(c.other.join(" ")).not.toMatch(/Consignes/);
    // Même technique (le bloc d'analgésie ne compte pas comme technique principale) : confirmé
    let p = easypmPreview(copy(`${ag}\nConsignes post-op : AG`), data).patients[0];
    expect([p.verdict, p.mismatch]).toEqual(["confirmé", ""]);
    let r = casesFromEasypm(copy(`${ag}\nConsignes post-op : AG`), data, catalog, [], now);
    expect(r.toCheck).toEqual([]);
    expect(r.added[0]).toMatchObject({ general_anesthesia: true, regional_types: ["membre_inferieur"] });
    // Rachi + sédation des deux côtés : confirmé ; la sédation s'ajoute aux procédures
    p = easypmPreview(copy("Protocole d'anesthésie : Rachianesthésie\nActes d'anesthésie : Rachianesthésie ; VVP\nConsignes post-op : Rachianesthésie ; Sédation"), data).patients[0];
    expect(p.verdict).toBe("confirmé");
    r = casesFromEasypm(copy("Protocole d'anesthésie : Rachianesthésie\nActes d'anesthésie : Rachianesthésie ; VVP\nConsignes post-op : Rachianesthésie ; Sédation"), data, catalog, [], now);
    expect(r.added[0]).toMatchObject({ general_anesthesia: true, regional_types: ["rachianesthesie"] });
    expect(r.added[0].details.procedures).toEqual(["vvp", "sedation"]);
    // Différents : les deux gardés, à vérifier (fenêtre d'import et message après l'enregistrement)
    p = easypmPreview(copy(`${ag}\nConsignes post-op : Rachianesthésie`), data).patients[0];
    expect([p.verdict, p.mismatch]).toEqual(["à vérifier", "protocole : AG · consignes post-op : rachianesthésie"]);
    r = casesFromEasypm(copy(`${ag}\nConsignes post-op : Rachianesthésie`), data, catalog, [], now);
    expect(r.toCheck).toEqual([{ initials: "FN", mismatch: "protocole : AG · consignes post-op : rachianesthésie" }]);
    expect(r.added[0]).toMatchObject({ general_anesthesia: true, regional_types: ["membre_inferieur", "rachianesthesie"] });
    // Consignes post-op seules (protocole introuvable) : elles donnent la technique
    p = easypmPreview(copy("Consignes post-op : Sédation"), data).patients[0];
    expect([p.verdict, p.done]).toEqual(["consignes post-op", "Sédation"]);
    r = casesFromEasypm(copy("Consignes post-op : Sédation"), data, catalog, [], now);
    // Sédation seule : le code « AG / sédation » ; le cas est valide pour le serveur (sinon refusé, et plus modifiable)
    expect(r.added[0]).toMatchObject({ general_anesthesia: true, regional_types: [], details: { procedures: ["sedation"] } });
    const parsed = ROW_SCHEMAS.cases.safeParse({ ...r.added[0], id: "00000000-0000-4000-8000-000000000003", stage_id: "00000000-0000-4000-8000-000000000004", tutor_id: null, created_at: "2026-12-23T18:00:00.000Z" });
    expect(parsed.error?.issues.map((i) => `${i.path.join(".")} ${i.message}`) ?? []).toEqual([]);
    // Protocole « sédation » et consignes « AG » : même code, confirmé
    p = easypmPreview(copy("Protocole d'anesthésie : Sédation\nActes d'anesthésie : Sédation ; VVP\nConsignes post-op : AG"), data).patients[0];
    expect([p.verdict, p.mismatch]).toEqual(["confirmé", ""]);
    r = casesFromEasypm(copy("Consignes post-op : ALR"), data, catalog, [], now);
    expect(r.added[0]).toMatchObject({ general_anesthesia: false, regional_types: ["autre_alr"] });
    // Protocole seul : comme avant
    expect(easypmPreview(copy(ag), data).patients[0].verdict).toBe("protocole");
  });

  it("hors stage ou sans date : écarté avec la raison", () => {
    const r = casesFromEasypm(COPY.replace(/23\/12\/2026/g, "23/12/2025"), data, catalog, [], now);
    expect(r.added).toHaveLength(0);
    expect(r.skipped.map((s) => s.reason)).toEqual(["aucun stage ce jour-là", "aucun stage ce jour-là"]);
    expect(isoOf("3/1/27")).toBe("2027-01-03");
  });
});

describe("cas de sédation importés avant le code « AG / sédation »", () => {
  it("réparés à l'arrivée : le serveur les accepte (et la correction n'est plus masquée)", () => {
    const old = { id: "00000000-0000-4000-8000-000000000001", stage_id: "00000000-0000-4000-8000-000000000002", case_date: "2026-12-21", patient_initials: "FN", operation: "Coloscopie", operation_category: "X", pediatric_under_4: false, general_anesthesia: false, regional_types: [], technical_acts: [], other_labels: {}, details: { procedures: ["sedation"] }, planned: false, off_record: false, participation: 3, tutor_id: null, signature_id: null, notes: "", created_at: "2026-12-21T10:00:00.000Z" };
    expect(ROW_SCHEMAS.cases.safeParse(old).success).toBe(false);
    expect(upgradeRow("cases", old)).toMatchObject({ general_anesthesia: true });
    expect(ROW_SCHEMAS.cases.safeParse(upgradeRow("cases", old)).success).toBe(true);
    // Hors carnet : pas de technique exigée, rien n'est changé
    expect(upgradeRow("cases", { ...old, off_record: true })).toMatchObject({ general_anesthesia: false });
  });
});

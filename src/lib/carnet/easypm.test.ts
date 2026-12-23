import { describe, expect, it } from "vitest";
import { SURGERY_CATALOG } from "@/lib/preop/surgeries";
import type { SurgeryItem } from "@/lib/preop/catalog";
import { parseConsultation, parsePastedConsultations } from "@/lib/preop/case-sheet/parse";
import { applyMutations } from "./logic";
import { casesFromEasypm, isEasypmText, isoOf } from "./easypm";
import { emptyCarnetData, type CarnetCase, type CarnetStage, type CarnetSupervisor } from "./types";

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

  it("hors stage ou sans date : écarté avec la raison", () => {
    const r = casesFromEasypm(COPY.replace(/23\/12\/2026/g, "23/12/2025"), data, catalog, [], now);
    expect(r.added).toHaveLength(0);
    expect(r.skipped.map((s) => s.reason)).toEqual(["aucun stage ce jour-là", "aucun stage ce jour-là"]);
    expect(isoOf("3/1/27")).toBe("2027-01-03");
  });
});

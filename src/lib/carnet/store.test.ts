import { afterEach, describe, expect, it, vi } from "vitest";
import { ROW_SCHEMAS } from "./schemas";
import { CarnetStore } from "./store";
import { putRow } from "./mutations";
import { emptyCarnetData, type CarnetCase, type CarnetMutation } from "./types";

// Serveur fictif : valide comme /api/carnet/sync (sans la réparation de compat, pour reproduire un refus) et garde les lignes
function fakeServer() {
  const cases = new Map<string, Record<string, unknown>>();
  return vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const { mutations } = JSON.parse(String(init.body)) as { mutations: CarnetMutation[] };
      const results = mutations.map((m) => {
        if (m.op !== "put" || m.collection !== "cases") return { id: m.id, ok: true };
        const row = m.row as Record<string, unknown> & { id: string };
        const ok = ROW_SCHEMAS.cases.safeParse(row).success;
        if (ok) cases.set(row.id, row);
        return ok ? { id: m.id, ok: true } : { id: m.id, ok: false, retryable: false, error: "Technique d'anesthésie requise" };
      });
      return new Response(JSON.stringify({ results }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    return new Response(JSON.stringify({ ...emptyCarnetData(), cases: [...cases.values()] }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
}

const sedation: CarnetCase = {
  id: "00000000-0000-4000-8000-0000000000a1", stage_id: "00000000-0000-4000-8000-0000000000b1", case_date: "2026-12-21", patient_initials: "FN", operation: "Coloscopie", operation_category: "X",
  pediatric_under_4: false, general_anesthesia: false, regional_types: [], technical_acts: [], other_labels: {}, details: { procedures: ["sedation"] },
  planned: false, off_record: false, participation: 3, tutor_id: null, signature_id: null, notes: "", created_at: "2026-12-21T10:00:00.000Z",
};

afterEach(() => vi.unstubAllGlobals());

describe("CarnetStore : un cas refusé puis corrigé", () => {
  it("la correction enregistrée remplace le refus (elle n'est plus masquée)", async () => {
    vi.stubGlobal("fetch", fakeServer());
    const store = new CarnetStore("u1");
    await store.init();
    store.commit([putRow("cases", sedation)]);
    await store.sync();
    expect(store.getState().status.rejected).toHaveLength(1);
    // Corrigé dans le formulaire (AG / sédation cochée) : affiché tout de suite, et après l'envoi
    store.commit([putRow("cases", { ...sedation, general_anesthesia: true, operation: "Coloscopie totale" })]);
    expect(store.getState().status.rejected).toHaveLength(0);
    expect(store.getState().data.cases[0]).toMatchObject({ general_anesthesia: true, operation: "Coloscopie totale" });
    await store.sync();
    expect(store.getState().data.cases).toHaveLength(1);
    expect(store.getState().data.cases[0]).toMatchObject({ general_anesthesia: true, operation: "Coloscopie totale" });
  });
});

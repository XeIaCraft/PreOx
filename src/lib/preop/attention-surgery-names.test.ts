import { describe, expect, it } from "vitest";
import { attentionPoints } from "./attention";
import { DEFAULT_CATALOGS } from "./catalog-defaults";
import { consultationScores } from "./consultation-scores";
import { emptyConsultation, type ConsultationState } from "./dossier";
import { surgeryFromItem } from "./surgery-search";

const surgeries = DEFAULT_CATALOGS.surgeries;
const withSurgery = (re: RegExp): ConsultationState => {
  const s = surgeries.find((x) => re.test(x.name));
  if (!s) throw new Error(`no surgery ${re}`);
  return { ...emptyConsultation(), patient: { age: 60, sex: "F", weightKg: 70, heightCm: 165 }, surgery: surgeryFromItem(emptyConsultation().surgery, s) };
};
const ids = (c: ConsultationState) => attentionPoints(c, consultationScores(c)).map((p) => p.id);
const titles = (c: ConsultationState) => attentionPoints(c, consultationScores(c)).map((p) => p.title);

describe("surgery-specific points match the operation, not a word inside it", () => {
  it("laparoscopic cholecystectomy: neither a cystectomy nor a laparotomy", () => {
    const c = withSurgery(/^Cholécystectomie cœlioscopique$/);
    expect(titles(c)).not.toContain("Cystectomie");
    expect(ids(c)).not.toContain("laparotomy");
  });
  it("open cholecystectomy is still a laparotomy; a cystectomy is still a cystectomy", () => {
    expect(ids(withSurgery(/^Cholécystectomie par laparotomie$/))).toContain("laparotomy");
    expect(titles(withSurgery(/^Cystectomie totale$/))).toContain("Cystectomie");
  });
});

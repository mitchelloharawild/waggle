import { describe, expect, it } from "vitest";
import { question } from "@/test/questions";
import { summariseTraits } from "./lineage";

const at = (day: number) => new Date(Date.UTC(2026, 0, 1 + day)).toISOString();
const visit = (day: number, temperament: string, origin = "observed", colonyId = "c1") => ({
  colonyId,
  inspectedAt: at(day),
  answers: [{ questionId: "temperament", value: temperament, origin }],
});

describe("trait summaries", () => {
  const reigns = [{ id: "r", queenId: "q", colonyId: "c1", fromAt: at(0), toAt: at(200) }];

  it("leaves out the first 6 weeks, other colonies, later queens and answers nobody checked", () => {
    const [summary] = summariseTraits(reigns, [question("temperament")], [
      visit(10, "hostile"),
      visit(41, "hostile"),
      visit(42, "calm"),
      visit(80, "calm"),
      visit(100, "edgy"),
      visit(120, "hostile", "carried"),
      visit(130, "hostile", "observed", "c2"),
      visit(201, "hostile"),
    ]);
    expect(summary).toMatchObject({ inspections: 3, counts: [{ value: "calm", count: 2 }, { value: "edgy", count: 1 }] });
  });

  it("says nothing when nothing was observed", () => {
    expect(summariseTraits(reigns, [question("temperament")], [visit(5, "calm")])).toEqual([]);
  });
});

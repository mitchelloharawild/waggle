import { expect, it } from "vitest";
import { parse, printableSize, settingsFor } from "./settings";

it("never makes a row longer than the print head", () => {
  const label = { model: "M110", widthMm: 50, heightMm: 70 } as const;
  expect(printableSize({ ...label, turned: false })).toMatchObject({ width: 384, height: 559 });
  expect(printableSize({ ...label, turned: true })).toMatchObject({ width: 559, height: 384 });
  expect(printableSize({ ...label, widthMm: 30, heightMm: 20, turned: false })).toMatchObject({ width: 240, height: 160 });
});

it.each([
  // Read as 40 wide, but 30 across the roll.
  ["M110", 40, 30, true, 30, 40],
  // Could not go in, so it was typed as it lies on the roll.
  ["M110", 50, 70, true, 50, 70],
  ["M110", 70, 50, true, 50, 70],
  ["M110", 40, 30, false, 40, 30],
  ["M02", 60, 48, true, 48, 60],
] as const)("keeps the settings of a %s from before, %i × %i", (model, widthMm, heightMm, sideways, across, along) => {
  const now = { ...settingsFor(model), widthMm: across, heightMm: along, turned: sideways, device: "bluetooth" };
  const old = { ...now, turned: undefined, widthMm, heightMm, sideways };
  expect(parse(JSON.stringify(old))).toEqual(now);
});

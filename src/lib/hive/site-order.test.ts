import { expect, it } from "vitest";
import { inSiteOrder, movedBy } from "./site-order";

const ids = (order: string[] | null | undefined, given = "abcd") => inSiteOrder([...given].map((id) => ({ id })), order).map((c) => c.id).join("");

it("puts colonies in the site's order, and those it does not name last as they were", () => {
  expect(ids(null)).toBe("abcd");
  expect(ids(undefined)).toBe("abcd");
  expect(ids(["d", "b", "a", "c"])).toBe("dbac");
  expect(ids(["c", "gone", "b"])).toBe("cbad");
});

it("moves one a place up or down, and not past an end", () => {
  expect(movedBy(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
  expect(movedBy(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
  expect(movedBy(["a", "b", "c"], "a", -1)).toBeNull();
  expect(movedBy(["a", "b", "c"], "c", 1)).toBeNull();
  expect(movedBy(["a"], "x", 1)).toBeNull();
});

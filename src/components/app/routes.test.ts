import { describe, expect, it } from "vitest";
import { matchRoute, type AppRoute } from "./routes";

const screen = () => null;
const routes: AppRoute[] = ["", "colonies/:colonyId", "colonies/new", "colonies/:colonyId/inspect"].map((path) => ({ path, screen }));
const find = (path: string) => {
  const m = matchRoute(routes, path);
  return m && [m.route.path, m.params];
};

describe("matchRoute", () => {
  it("reads params and prefers fixed words", () => {
    expect(find("")).toEqual(["", {}]);
    expect(find("/colonies/new/")).toEqual(["colonies/new", {}]);
    expect(find("colonies/a%20b/inspect")).toEqual(["colonies/:colonyId/inspect", { colonyId: "a b" }]);
    expect(find("nothing/here")).toBeNull();
  });
});

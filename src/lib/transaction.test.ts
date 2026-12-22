import { expect, it } from "vitest";
import { prisma } from "@/test/db";

const { serializable } = await import("./transaction");

it("keeps trying while other groups' writes get in the way", async () => {
  let tries = 0;
  const count = await serializable(async (tx) => {
    if (++tries < 9) throw new Error("could not serialize access due to concurrent update");
    return tx.group.count();
  });
  expect(count).toBe(await prisma.group.count());
  expect(tries).toBe(9);
});

it("does not repeat other errors", async () => {
  let tries = 0;
  await expect(serializable(async () => { tries++; throw new Error("no"); })).rejects.toThrow("no");
  expect(tries).toBe(1);
});

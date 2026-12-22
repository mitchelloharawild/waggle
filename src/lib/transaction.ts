import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { DomainError } from "@/lib/errors";

/** Whether another transaction got in the way, so this one is worth running again. */
export function isRetryable(err: unknown): boolean {
  if (err instanceof Prisma.PrismaClientKnownRequestError) return err.code === "P2034" || err.code === "P2002";
  const text = err instanceof Error ? `${err.name} ${err.message} ${String((err as { cause?: unknown }).cause ?? "")}` : "";
  return /TransactionWriteConflict|could not serialize|deadlock detected|SQLITE_BUSY|database is locked/i.test(text);
}

/** Run a serializable transaction, starting again when a concurrent one conflicts. */
export async function serializable<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  let last: unknown;
  for (let attempt = 0; attempt < 10; attempt++) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 15_000,
      });
    } catch (err) {
      if (!isRetryable(err)) throw err;
      last = err;
      await new Promise((resolve) => setTimeout(resolve, Math.min(15 * 2 ** attempt, 500) * (0.5 + Math.random())));
    }
  }
  if (last instanceof Prisma.PrismaClientKnownRequestError && last.code === "P2002") throw new DomainError("CONFLICT", "ID_TAKEN");
  throw last;
}

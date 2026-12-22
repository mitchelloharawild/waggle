/**
 * Demo data: `npm run db:seed`. Makes a new demo group each run, never deletes
 * anything, and prints the group's address and some tag addresses. With --json
 * it prints the ids, for the browser tests.
 */
import "dotenv/config";
import { prisma } from "@/lib/db";
import { env } from "@/lib/env";
import { tagUrl } from "@/lib/services/tags";
import { createDemoGroup } from "./demo";

async function main() {
  const { groupId, memberId, colonies, tags } = await createDemoGroup();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ groupId, memberId, colonies, tags: Object.fromEntries(tags.map((t) => [t.asset?.code ?? "blank", t.token])) }));
    return;
  }
  console.log(`Group: ${env().BASE_URL}/groups/${groupId}`);
  for (const [name, code] of [["Banksia, box 014", "014"], ["Grevillea, box 009", "009"], ["In storage, box 022", "022"], ["Blank tag", null]] as const) {
    const tag = tags.find((t) => (t.asset?.code ?? null) === code);
    if (tag) console.log(`${name}: ${tagUrl(tag.token)}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());

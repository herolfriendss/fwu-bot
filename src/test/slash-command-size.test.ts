import { describe, expect, it } from "vitest";
import { EXTRA_SLASH_COMMANDS, SLASH_COMMANDS } from "@/lib/slash-commands";

type Node = { name?: string; description?: string; choices?: { name: string; value: string | number }[]; options?: Node[] };

/** Discord counts names, descriptions, choice names and values: max 8000 per command (error 50035). */
function discordLength(node: Node): number {
  let total = (node.name ?? "").length + (node.description ?? "").length;
  for (const choice of node.choices ?? []) total += String(choice.name).length + String(choice.value).length;
  for (const option of node.options ?? []) total += discordLength(option);
  return total;
}

describe("taille des commandes slash", () => {
  it("reste sous la limite Discord de 8000 caractères, avec une marge de 200", () => {
    for (const command of [...SLASH_COMMANDS, ...EXTRA_SLASH_COMMANDS] as Node[]) {
      expect(discordLength(command), `/${command.name}`).toBeLessThanOrEqual(7800);
    }
  });
});

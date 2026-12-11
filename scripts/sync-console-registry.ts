// Régénère le registre de commandes de la page /console/ (mode démonstration) depuis le code des bots.
// Usage : npx tsx scripts/sync-console-registry.ts          (réécrit public/console/index.html)
//         npx tsx scripts/sync-console-registry.ts --check  (échoue si la page est désynchronisée)
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { consoleRegistryLine, replaceRegistryLine } from "../src/lib/console-registry";

const file = fileURLToPath(new URL("../public/console/index.html", import.meta.url));
const html = readFileSync(file, "utf8");
const next = replaceRegistryLine(html, consoleRegistryLine());
if (process.argv.includes("--check")) {
  if (next !== html) { console.error("public/console/index.html est désynchronisé : lancez npx tsx scripts/sync-console-registry.ts"); process.exit(1); }
  console.log("Registre de la console à jour.");
} else if (next !== html) { writeFileSync(file, next); console.log("Registre de la console mis à jour."); }
else console.log("Rien à changer.");

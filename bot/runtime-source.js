// Pour les tests qui vérifient le câblage du processus : le code de bot/index.js et des modules
// qui en ont été extraits (bot/routers/, mission 04 B-12), lus comme une seule source.
import { readdirSync, readFileSync } from "node:fs";

export function runtimeFiles() {
  const dir = new URL("./routers/", import.meta.url);
  const routers = readdirSync(dir).filter((name) => name.endsWith(".js") && !name.endsWith(".test.js")).sort();
  return [new URL("./index.js", import.meta.url), ...routers.map((name) => new URL(name, dir))];
}

// Dans un routeur, `ctx.X` est la valeur X de index.js lue par un accesseur : la source est
// présentée sans ce préfixe pour que les tests de câblage vérifient le même texte qu'avant.
export function runtimeSource() {
  return runtimeFiles()
    .map((url) => {
      const text = readFileSync(url, "utf8");
      return url.pathname.includes("/routers/") ? text.replace(/\bctx\./g, "") : text;
    })
    .join("\n");
}

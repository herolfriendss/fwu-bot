#!/usr/bin/env node
// LOGS V2 — bot installateur (décisions 113 et 172). À lancer par l'OWNER sur le VPS, depuis le dossier
// du bot principal (même base de données, donc même serveur de logs configuré) :
//
//   LOGS_INSTALLER_TOKEN=… node --env-file=.env scripts/logs-installer.mjs --ecrivain <ID de PRIME> --ecrivain <ID de SUCK ME>
//   … puis la même commande avec --appliquer
//
// Le token de l'installateur n'est jamais écrit dans le dépôt ni affiché. Options :
//   --hub <id>        serveur de logs (par défaut : celui réglé avec /logs hub)
//   --ecrivain <id>   bot qui publie les journaux, à répéter (PRIME, qui relaie les journaux des
//                     bots dédiés, et SUCK ME, qui porte /logs : décision 172)
//   --appliquer       crée et répare (sinon simple aperçu)
import { Client, GatewayIntentBits } from "discord.js";
import { logsHubGuildId } from "../logs-config.js";
import { formatInstallerReport, runLogsInstaller } from "../logs-installer.js";

const args = process.argv.slice(2);
const value = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const token = String(process.env.LOGS_INSTALLER_TOKEN ?? "").trim();
if (!token) {
  console.error("❌ LOGS_INSTALLER_TOKEN absent. Exemple : read -rs LOGS_INSTALLER_TOKEN && export LOGS_INSTALLER_TOKEN");
  process.exit(1);
}
const hubId = value("--hub") ?? logsHubGuildId();
const writerIds = args.flatMap((arg, i) => (arg === "--ecrivain" ? [args[i + 1]] : []));
const apply = args.includes("--appliquer");

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const timeout = setTimeout(() => { console.error("❌ Connexion à Discord trop longue."); process.exit(1); }, 60_000);
try {
  await client.login(token);
  await new Promise((resolve) => (client.isReady() ? resolve() : client.once("clientReady", resolve)));
  const report = await runLogsInstaller({ client, hubId, writerIds: writerIds.length ? writerIds : [undefined], apply });
  console.log(formatInstallerReport(report));
  process.exitCode = report.blocking.length ? 2 : 0;
} catch (error) {
  console.error(`❌ ${error instanceof Error ? error.message : "Échec de l'installateur."}`);
  process.exitCode = 1;
} finally {
  clearTimeout(timeout);
  await client.destroy();
}

// Migration de la décision 166 : une base créée avant l'expiration des factures (statut 'expired' absent de la
// contrainte CHECK) est recopiée sans perte au démarrage.
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-invoices-migration-")), "db.sqlite");
const { db } = await import("../database.js");
db.exec(`CREATE TABLE fisc_invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT, guild_id TEXT NOT NULL, issuer_id TEXT NOT NULL, debtor_id TEXT NOT NULL,
    amount INTEGER NOT NULL CHECK(amount > 0), owed INTEGER NOT NULL CHECK(owed >= 0), reason TEXT NOT NULL,
    days INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending'
      CHECK(status IN ('pending','accepted','defaulted','paid','refused','cancelled','written_off')),
    penalized INTEGER NOT NULL DEFAULT 0, penalty_owed INTEGER NOT NULL DEFAULT 0 CHECK(penalty_owed >= 0),
    created_at INTEGER NOT NULL, accepted_at INTEGER, due_at INTEGER, closed_at INTEGER, updated_at INTEGER NOT NULL
  )`);
const G = "900000000000000777";
db.prepare("INSERT INTO fisc_invoices(guild_id,issuer_id,debtor_id,amount,owed,reason,days,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
  .run(G, "900000000000000771", "900000000000000772", 300, 300, "Ancienne", 3, "pending", 1000, 1000);
db.prepare("INSERT INTO fisc_invoices(guild_id,issuer_id,debtor_id,amount,owed,reason,days,status,created_at,updated_at,accepted_at,due_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)")
  .run(G, "900000000000000771", "900000000000000772", 200, 50, "Acceptée", 3, "accepted", 1000, 1000, 1000, 5000);
const inv = await import("./fisc-invoices.js");

test("migration : lignes conservées à l'identique, statut 'expired' accepté, index recréés", () => {
  const rows = db.prepare("SELECT id, amount, owed, status, reason FROM fisc_invoices ORDER BY id").all().map((r) => ({ ...r }));
  assert.deepEqual(rows, [
    { id: 1, amount: 300, owed: 300, status: "pending", reason: "Ancienne" },
    { id: 2, amount: 200, owed: 50, status: "accepted", reason: "Acceptée" },
  ]);
  assert.equal(inv.expirePendingInvoices(1000 + 7 * 86_400_000), 1);
  assert.equal(inv.invoiceById(G, 1).status, "expired");
  assert.equal(inv.invoiceById(G, 2).status, "accepted", "une facture acceptée n'expire jamais");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='fisc_invoices_before_expiry'").get().n, 0);
  const indexes = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND tbl_name='fisc_invoices' AND name LIKE 'fisc_invoices_%'").all().map((r) => r.name).sort();
  assert.deepEqual(indexes, ["fisc_invoices_debtor_idx", "fisc_invoices_due_idx", "fisc_invoices_issuer_idx"]);
});

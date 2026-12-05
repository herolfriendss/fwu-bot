import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { db } from "./database.js";
import {
  WET_DENIED,
  banWetAccountsAcrossNetwork,
  canManageWet,
  canReadWet,
  createWetCase,
  enforceWetOnJoin,
  getActiveWetCase,
  getWetCaseAccounts,
  handleWetInteraction,
  isWet,
  isWetOperator,
  isWetOwner,
  linkWetAccount,
  listWetCases,
  listWetOperatorRoles,
  setWetOperatorRole,
  revokeWetCase,
  unbanWetAccountsAcrossNetwork,
  processPendingWetUnbans,
  processPendingWetBans,
} from "./wet.js";

const OWNER = "100000000000000001";
const SYS = "100000000000000002";
const MEMBER = "100000000000000003";
const ALT = "100000000000000004";
const SYS_ROLE = "200000000000000001";
const GUILD = "300000000000000001";
const EVIDENCE = "https://discord.com/channels/300000000000000001/400000000000000001/500000000000000001";

process.env.PND_OWNER_DISCORD_ID = OWNER;

beforeEach(() => {
  db.exec("DELETE FROM wet_operator_roles; DELETE FROM wet_unban_jobs; DELETE FROM wet_ban_jobs; DELETE FROM wet_audit_events; DELETE FROM wet_case_accounts; DELETE FROM wet_cases;");
});

function user(id, extra = {}) {
  return { id, username: `user-${id.slice(-3)}`, bot: false, createdTimestamp: 1_700_000_000_000, ...extra };
}

function member(id, roles = []) {
  return {
    id,
    guild: { id: GUILD, ownerId: "300000000000000009" },
    roles: { cache: new Map(roles.map((role) => [role, {}])) },
  };
}

test("WET is OWNER-managed; SYS+ can only consult", () => {
  const settings = { sysPlus: { roleId: SYS_ROLE } };
  assert.equal(isWetOwner(member(OWNER)), true);
  assert.equal(isWetOwner(member(SYS)), false);
  assert.equal(canReadWet(member(OWNER), settings), true);
  assert.equal(canReadWet(member(SYS, [SYS_ROLE]), settings), true);
  assert.equal(canReadWet(member(MEMBER), settings), false);
  assert.match(WET_DENIED, /OWNER/);
});

test("WET service functions independently enforce the single configured OWNER", () => {
  assert.throws(
    () => createWetCase({ guildId: GUILD, actorId: SYS, user: user(MEMBER), reason: "Contournement confirmé et documenté", evidence: EVIDENCE }),
    /Seul l'OWNER technique/,
  );
  assert.throws(
    () => createWetCase({ guildId: GUILD, actorId: OWNER, user: user(OWNER), reason: "Compte OWNER protégé et non sanctionnable", evidence: EVIDENCE }),
    /OWNER technique est protégé/,
  );
  assert.throws(
    () => linkWetAccount({ guildId: GUILD, actorId: SYS, sourceUserId: MEMBER, user: user(ALT), reason: "Preuve du lien entre les deux comptes", evidence: EVIDENCE }),
    /Seul l'OWNER technique/,
  );
  assert.throws(
    () => revokeWetCase(MEMBER, { guildId: GUILD, actorId: SYS, reason: "Réexamen complet et décision de levée" }),
    /Seul l'OWNER technique/,
  );
});

test("creates a network WET case with evidence and public account metadata", () => {
  const caseId = createWetCase({
    guildId: GUILD,
    actorId: OWNER,
    user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées",
    evidence: EVIDENCE,
    now: 1_800_000_000_000,
  });
  const entry = getActiveWetCase(MEMBER);
  assert.equal(entry.id, caseId);
  assert.equal(entry.added_by, OWNER);
  assert.equal(entry.evidence_url, EVIDENCE);
  assert.equal(entry.username_snapshot, `user-${MEMBER.slice(-3)}`);
  assert.equal(entry.account_created_at, 1_700_000_000_000);
  assert.equal(isWet(MEMBER), true);
  assert.equal(listWetCases()[0].accounts.length, 1);
});

test("refuses duplicate active cases, weak reasons and non-HTTPS evidence", () => {
  createWetCase({ guildId: GUILD, actorId: OWNER, user: user(MEMBER), reason: "Contournement confirmé avec preuves", evidence: EVIDENCE });
  assert.throws(
    () => createWetCase({ guildId: GUILD, actorId: OWNER, user: user(MEMBER), reason: "Autre motif documenté", evidence: EVIDENCE }),
    /déjà en WET/,
  );
  assert.throws(
    () => createWetCase({ guildId: GUILD, actorId: OWNER, user: user(ALT), reason: "court", evidence: EVIDENCE }),
    /au moins 10 caractères/,
  );
  assert.throws(
    () => createWetCase({ guildId: GUILD, actorId: OWNER, user: user(ALT), reason: "Motif assez détaillé", evidence: "http://example.com/proof" }),
    /HTTPS/,
  );
  assert.equal(isWet(ALT), false);
});

test("links an alternate only with explicit evidence; the case enforces both accounts", () => {
  const caseId = createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  const linkedCaseId = linkWetAccount({
    guildId: GUILD, actorId: OWNER, sourceUserId: MEMBER, user: user(ALT),
    reason: "Preuve directe du lien entre les deux comptes", evidence: EVIDENCE,
  });
  assert.equal(linkedCaseId, caseId);
  assert.equal(isWet(MEMBER), true);
  assert.equal(isWet(ALT), true);
  assert.equal(getWetCaseAccounts(caseId).length, 2);
  assert.equal(getActiveWetCase(ALT).linked_from_id, MEMBER);
  assert.throws(
    () => linkWetAccount({
      guildId: GUILD, actorId: OWNER, sourceUserId: MEMBER, user: user(ALT),
      reason: "Preuve directe du lien entre les deux comptes", evidence: EVIDENCE,
    }),
    /déjà lié/,
  );
});

test("a WET account is blocked on join; a normal account continues", async () => {
  createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  const events = [];
  const joined = {
    id: MEMBER,
    guild: { id: GUILD },
    ban: async ({ reason }) => events.push(reason),
  };
  assert.equal(await enforceWetOnJoin(joined, (event) => events.push(event)), true);
  assert.equal(events.length, 2);
  assert.equal(events[0], "WET · dossier " + getActiveWetCase(MEMBER).id.slice(0, 8) + " · Contournement documenté des sanctions répétées");
  assert.equal(events[1], "wet_rebanned");
  assert.equal(await enforceWetOnJoin({ id: ALT, guild: { id: GUILD }, ban: async () => {} }), false);
});

test("WET bans across connected guilds and preserves existing bans", async () => {
  const created = [];
  const makeGuild = (id, ownerId = "300000000000000009") => ({
    id, ownerId,
    bans: {
      fetch: async (userId) => {
        if (userId === ALT && id === "300000000000000002") return { user: { id: userId } };
        throw Object.assign(new Error("not banned"), { code: 10026 });
      },
      create: async (userId) => created.push([id, userId]),
    },
  });
  const client = { guilds: { cache: new Map([
    ["a", makeGuild("300000000000000001")],
    ["b", makeGuild("300000000000000002")],
  ]) } };
  const ownerGuild = makeGuild("300000000000000003", MEMBER);
  client.guilds.cache.set("owner", ownerGuild);
  const result = await banWetAccountsAcrossNetwork(client, [{ user_id: MEMBER }, { user_id: ALT }], {
    id: "12345678-1234-1234-1234-123456789012", reason: "test",
  });
  assert.equal(result.banned, 4);
  assert.equal(result.alreadyBanned, 1);
  assert.equal(result.skippedOwner, 1);
  assert.equal(result.failed.length, 0);
  assert.equal(created.length, 4);
});

test("requeues UNWET when an immediate WET ban completes after the first unban worker pass", async () => {
  const caseId = createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  db.exec(`
    CREATE TABLE IF NOT EXISTS blacklist_entries (
      guild_id TEXT NOT NULL, user_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY(guild_id,user_id)
    );
    DELETE FROM blacklist_entries;
  `);
  let storedBan = null;
  let finishCreate;
  const createGate = new Promise((resolve) => { finishCreate = resolve; });
  const guild = {
    id: GUILD,
    ownerId: "300000000000000009",
    bans: {
      fetch: async () => {
        if (!storedBan) throw Object.assign(new Error("not banned"), { code: 10026 });
        return storedBan;
      },
      create: async (userId, options) => {
        await createGate;
        storedBan = { user: { id: userId }, reason: options.reason };
      },
      remove: async () => { storedBan = null; },
    },
  };
  const client = { guilds: { cache: new Map([[GUILD, guild]]) } };
  const creating = banWetAccountsAcrossNetwork(client, [{ user_id: MEMBER }], {
    id: caseId, reason: "Contournement documenté des sanctions répétées",
  }, [guild]);
  await new Promise((resolve) => setImmediate(resolve));
  revokeWetCase(MEMBER, {
    guildId: GUILD, actorId: OWNER, reason: "Réexamen complet et décision de levée",
    guildIds: [GUILD],
  });
  const earlyWorker = await processPendingWetUnbans(client);
  assert.equal(earlyWorker.notBanned, 1);
  assert.equal(storedBan, null);
  finishCreate();
  await creating;
  assert.equal(db.prepare("SELECT status FROM wet_unban_jobs WHERE case_id=? AND guild_id=? AND user_id=?").get(caseId, GUILD, MEMBER).status, "pending");
  const recovery = await processPendingWetUnbans(client);
  assert.equal(recovery.unbanned, 1);
  assert.equal(storedBan, null);
  assert.equal(db.prepare("SELECT status FROM wet_unban_jobs WHERE case_id=? AND guild_id=? AND user_id=?").get(caseId, GUILD, MEMBER).status, "completed");
});

test("unwet revokes the complete linked case and leaves a historical audit trail", async () => {
  const caseId = createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  linkWetAccount({
    guildId: GUILD, actorId: OWNER, sourceUserId: MEMBER, user: user(ALT),
    reason: "Preuve directe du lien entre les deux comptes", evidence: EVIDENCE,
  });
  const revoked = revokeWetCase(MEMBER, {
    guildId: GUILD, actorId: OWNER, reason: "Réexamen complet et décision de levée",
  });
  assert.equal(revoked.id, caseId);
  assert.equal(revoked.accounts.length, 2);
  assert.equal(isWet(MEMBER), false);
  assert.equal(isWet(ALT), false);
  assert.equal(listWetCases().length, 0);
  assert.equal(
    revokeWetCase(MEMBER, { guildId: GUILD, actorId: OWNER, reason: "Nouvelle levée documentée" }),
    null,
  );
});

test("unwet queues every linked account and resumes exact-reason removals after a transient Discord failure", async () => {
  const caseId = createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  linkWetAccount({
    guildId: GUILD, actorId: OWNER, sourceUserId: MEMBER, user: user(ALT),
    reason: "Preuve directe du lien entre les deux comptes", evidence: EVIDENCE,
  });
  db.exec(`
    CREATE TABLE IF NOT EXISTS blacklist_entries (
      guild_id TEXT NOT NULL, user_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY(guild_id,user_id)
    );
  `);
  const revoked = revokeWetCase(MEMBER, {
    guildId: GUILD, actorId: OWNER, reason: "Réexamen complet et décision de levée",
    guildIds: [GUILD], now: 1_800_000_000_000,
  });
  assert.equal(revoked.id, caseId);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wet_unban_jobs WHERE case_id=? AND status='pending'").get(caseId).n, 2);
  let fetchAttempts = 0;
  const removed = [];
  const guild = {
    id: GUILD,
    ownerId: "300000000000000009",
    bans: {
      fetch: async (userId) => {
        fetchAttempts++;
        if (fetchAttempts === 1) throw Object.assign(new Error("temporary Discord failure"), { code: 50013 });
        return { user: { id: userId }, reason: `WET · dossier ${caseId.slice(0, 8)} · Contournement documenté des sanctions répétées` };
      },
      remove: async (userId) => removed.push(userId),
    },
  };
  const client = { guilds: { cache: new Map([[GUILD, guild]]) } };
  const first = await processPendingWetUnbans(client, { now: 1_800_000_000_000 });
  assert.equal(first.failed.length, 1);
  assert.equal(first.unbanned, 1);
  assert.equal(removed.length, 1);
  const retry = await processPendingWetUnbans(client, { now: 1_800_000_030_000 });
  assert.equal(retry.unbanned, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wet_unban_jobs WHERE case_id=? AND status='pending'").get(caseId).n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM wet_unban_jobs WHERE case_id=? AND status='completed'").get(caseId).n, 2);
  assert.equal(removed.length, 2);
});

test("durable WET unban queue waits while a local blacklist remains active", async () => {
  const caseId = createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  db.exec(`
    CREATE TABLE IF NOT EXISTS blacklist_entries (
      guild_id TEXT NOT NULL, user_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY(guild_id,user_id)
    );
    DELETE FROM blacklist_entries;
    INSERT INTO blacklist_entries(guild_id,user_id,added_by,added_at) VALUES('${GUILD}','${MEMBER}','${OWNER}',1);
  `);
  revokeWetCase(MEMBER, {
    guildId: GUILD, actorId: OWNER, reason: "Réexamen complet et décision de levée",
    guildIds: [GUILD], now: 1_800_000_000_000,
  });
  let removed = 0;
  const guild = {
    id: GUILD, ownerId: "300000000000000009",
    bans: {
      fetch: async (userId) => ({ user: { id: userId }, reason: `WET · dossier ${caseId.slice(0, 8)} · Contournement documenté des sanctions répétées` }),
      remove: async () => { removed++; },
    },
  };
  const client = { guilds: { cache: new Map([[GUILD, guild]]) } };
  const held = await processPendingWetUnbans(client, { now: 1_800_000_000_000 });
  assert.equal(held.stillBlacklisted, 1);
  assert.equal(removed, 0);
  db.prepare("DELETE FROM blacklist_entries WHERE guild_id=? AND user_id=?").run(GUILD, MEMBER);
  const resumed = await processPendingWetUnbans(client, { now: 1_800_000_300_000 });
  assert.equal(resumed.unbanned, 1);
  assert.equal(removed, 1);
});

test("WET unban recovery never removes a ban from a guild owner", async () => {
  const caseId = createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  revokeWetCase(MEMBER, {
    guildId: GUILD, actorId: OWNER, reason: "Réexamen complet et décision de levée",
    guildIds: [GUILD], now: 1_800_000_000_000,
  });
  let fetched = false;
  const guild = {
    id: GUILD, ownerId: MEMBER,
    bans: {
      fetch: async () => { fetched = true; throw new Error("must not inspect owner ban"); },
      remove: async () => { throw new Error("must not unban owner"); },
    },
  };
  const result = await processPendingWetUnbans({ guilds: { cache: new Map([[GUILD, guild]]) } }, { now: 1_800_000_000_000 });
  assert.equal(fetched, false);
  assert.equal(result.preservedOtherBan, 1);
  assert.equal(db.prepare("SELECT status FROM wet_unban_jobs WHERE case_id=?").get(caseId).status, "preserved");
});

test("unwet lifts only bans created by this exact WET case and preserves independent bans", async () => {
  const caseId = "12345678-1234-1234-1234-123456789012";
  db.exec(`
    CREATE TABLE IF NOT EXISTS blacklist_entries (
      guild_id TEXT NOT NULL, user_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY(guild_id,user_id)
    );
    DELETE FROM blacklist_entries;
  `);
  const removed = [];
  const makeGuild = (id, reason) => ({
    id,
    ownerId: "300000000000000009",
    bans: {
      fetch: async (userId) => {
        if (reason === null) throw Object.assign(new Error("not banned"), { code: 10026 });
        if (reason === "return-null") return null;
        if (reason === "lookup-error") throw Object.assign(new Error("permission denied"), { code: 50013 });
        return { user: { id: userId }, reason };
      },
      remove: async (userId) => removed.push([id, userId]),
    },
  });
  const client = { guilds: { cache: new Map([
    ["owned", makeGuild("300000000000000011", "WET · dossier 12345678 · motif documenté")],
    ["manual", makeGuild("300000000000000012", "Raid — décision de modération indépendante")],
    ["absent", makeGuild("300000000000000013", null)],
    ["null", makeGuild("300000000000000015", "return-null")],
    ["lookup-error", makeGuild("300000000000000014", "lookup-error")],
  ]) } };
  const result = await unbanWetAccountsAcrossNetwork(client, [{ user_id: MEMBER }], OWNER, { id: caseId, reason: "motif documenté" });
  assert.equal(result.unbanned, 1);
  assert.equal(result.preservedOtherBan, 1);
  assert.equal(result.notBanned, 2);
  assert.equal(result.failed.length, 1);
  assert.deepEqual(removed, [["300000000000000011", MEMBER]]);
});

test("unwet preserves a ban whose reason only imitates the WET case prefix", async () => {
  const caseEntry = { id: "12345678-1234-1234-1234-123456789012", reason: "Motif WET exact attendu" };
  const client = { guilds: { cache: new Map([[
    GUILD,
    {
      id: GUILD,
      ownerId: "300000000000000009",
      bans: {
        fetch: async (userId) => ({ user: { id: userId }, reason: "WET · dossier 12345678 · motif différent" }),
        remove: async () => { throw new Error("must preserve a non-exact ban reason"); },
      },
    },
  ]]) } };
  const result = await unbanWetAccountsAcrossNetwork(client, [{ user_id: MEMBER }], OWNER, caseEntry);
  assert.equal(result.preservedOtherBan, 1);
  assert.equal(result.unbanned, 0);
});

test("unwet keeps an account banned if a new WET case was opened after revocation", async () => {
  createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Nouveau dossier WET réouvert avec preuves", evidence: EVIDENCE,
  });
  const removed = [];
  const client = { guilds: { cache: new Map([[
    GUILD,
    {
      id: GUILD,
      ownerId: "300000000000000009",
      bans: {
        fetch: async (userId) => ({ user: { id: userId }, reason: "WET · dossier ancien · motif" }),
        remove: async (userId) => removed.push(userId),
      },
    },
  ]]) } };
  const result = await unbanWetAccountsAcrossNetwork(
    client, [{ user_id: MEMBER }], OWNER, { id: "12345678-1234-1234-1234-123456789012", reason: "Nouveau dossier WET réouvert avec preuves" },
  );
  assert.equal(result.stillWet, 1);
  assert.equal(result.unbanned, 0);
  assert.deepEqual(removed, []);
});

test("unwet never lifts an independent local blacklist ban", async () => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS blacklist_entries (
      guild_id TEXT NOT NULL, user_id TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
      added_by TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY(guild_id,user_id)
    );
    DELETE FROM blacklist_entries;
    INSERT INTO blacklist_entries(guild_id,user_id,added_by,added_at) VALUES('${GUILD}','${MEMBER}','${OWNER}',1);
  `);
  const client = { guilds: { cache: new Map([[
    GUILD,
    { id: GUILD, ownerId: "300000000000000009", bans: { remove: async () => { throw new Error("must not unban"); } } },
  ]]) } };
  const result = await unbanWetAccountsAcrossNetwork(client, [{ user_id: MEMBER }], OWNER, { id: "12345678-1234-1234-1234-123456789012", reason: "Ancien dossier WET" });
  assert.equal(result.stillBlacklisted, 1);
  assert.equal(result.unbanned, 0);
});

test("the /unwet interaction passes the revoked case to exact-reason unban", async () => {
  // The previous blacklist test intentionally leaves its row behind; isolate this case.
  db.prepare("DELETE FROM blacklist_entries WHERE guild_id=? AND user_id=?").run(GUILD, MEMBER);
  const reason = "Contournement documenté des sanctions répétées";
  const caseId = createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER), reason, evidence: EVIDENCE,
  });
  const removed = [];
  const guild = {
    id: GUILD,
    ownerId: "300000000000000009",
    bans: {
      fetch: async (userId) => ({
        user: { id: userId },
        reason: `WET · dossier ${caseId.slice(0, 8)} · ${reason}`,
      }),
      remove: async (userId) => removed.push(userId),
    },
  };
  const replies = [];
  const interaction = {
    isChatInputCommand: () => true,
    commandName: "unwet",
    guild: { id: GUILD },
    member: member(OWNER),
    user: { id: OWNER },
    client: { guilds: { cache: new Map([[GUILD, guild]]) } },
    options: { getString: (name) => name === "id" ? MEMBER : "Réexamen complet et décision de levée" },
    deferReply: async () => {},
    editReply: async (payload) => replies.push(payload),
  };
  assert.equal(await handleWetInteraction(interaction, null), true);
  assert.deepEqual(removed, [MEMBER]);
  assert.ok(replies.at(-1).content.includes("Débannissements WET : **1**"));
});


test("WET compensates a ban that completes after the case is revoked", async () => {
  createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  let currentBan = null;
  const memberToBan = {
    id: MEMBER,
    guild: {
      id: GUILD,
      bans: {
        fetch: async () => currentBan,
        remove: async (userId) => { assert.equal(userId, MEMBER); currentBan = null; },
      },
    },
    ban: async ({ reason }) => {
      currentBan = { reason };
      revokeWetCase(MEMBER, {
        guildId: GUILD, actorId: OWNER,
        reason: "Réexamen complet et décision de levée",
      });
    },
  };
  const events = [];
  assert.equal(await enforceWetOnJoin(memberToBan, (event) => events.push(event)), true);
  assert.equal(currentBan, null);
  assert.ok(events.includes("wet_reban_compensated"));
});


test("failed WET bans are durably retried and stop retrying after revocation", async () => {
  const caseId = createWetCase({
    guildId: GUILD, actorId: OWNER, user: user(MEMBER),
    reason: "Contournement documenté des sanctions répétées", evidence: EVIDENCE,
  });
  let failFirst = true;
  let bansCreated = 0;
  const guild = {
    id: GUILD, ownerId: "300000000000000009",
    bans: {
      fetch: async () => { if (failFirst) throw Object.assign(new Error("temporary"), { code: 50013 }); return null; },
      create: async () => { bansCreated++; },
    },
  };
  const client = { guilds: { cache: new Map([[GUILD,guild]]) } };
  const first = await banWetAccountsAcrossNetwork(client,[{user_id:MEMBER}],{id:caseId,reason:"Contournement documenté des sanctions répétées"});
  assert.equal(first.failed.length,1);
  assert.equal(db.prepare("SELECT status FROM wet_ban_jobs WHERE case_id=?").get(caseId).status,"pending");
  failFirst=false;
  const retry = await processPendingWetBans(client,{now:Date.now()+60_000});
  assert.equal(retry.banned,1);
  assert.equal(bansCreated,1);
  assert.equal(db.prepare("SELECT status FROM wet_ban_jobs WHERE case_id=?").get(caseId).status,"completed");
});

test("rôles autorisés par l'OWNER : créer sans preuve, mais ni lever ni choisir les rôles", async () => {
  const OP_ROLE = "200000000000000077";
  assert.throws(() => setWetOperatorRole({ guildId: GUILD, roleId: OP_ROLE, actorId: SYS, allowed: true }), /Seul l'OWNER technique/);
  assert.throws(() => setWetOperatorRole({ guildId: GUILD, roleId: GUILD, actorId: OWNER, allowed: true }), /@everyone/);
  assert.equal(setWetOperatorRole({ guildId: GUILD, roleId: OP_ROLE, actorId: OWNER, allowed: true }), true);
  assert.deepEqual(listWetOperatorRoles(GUILD), [OP_ROLE]);
  const operator = { ...member(SYS, [OP_ROLE]), roles: { cache: new Map([[OP_ROLE, {}]]), highest: { position: 5 } } };
  assert.equal(isWetOperator(operator), true);
  assert.equal(canManageWet(operator), true);
  assert.equal(isWetOperator(member(MEMBER)), false);

  const replies = [];
  const banned = [];
  const lowTarget = { id: MEMBER, roles: { highest: { position: 1 } }, ban: async () => banned.push(MEMBER) };
  const guild = {
    id: GUILD,
    ownerId: "300000000000000009",
    members: { fetch: async ({ user: id } = {}) => { if (id === MEMBER) return lowTarget; throw Object.assign(new Error("unknown"), { code: 10007 }); } },
    bans: { fetch: async () => { throw Object.assign(new Error("unknown"), { code: 10026 }); }, create: async (id) => banned.push(id) },
  };
  const base = (subcommand, strings, extra = {}) => ({
    isChatInputCommand: () => true,
    commandName: "wet",
    guild,
    member: operator,
    user: { id: SYS },
    client: { user: { id: "999999999999999999" }, guilds: { cache: new Map([[GUILD, guild]]) }, users: { fetch: async (id) => user(id) } },
    options: {
      getSubcommand: () => subcommand,
      getString: (name) => strings[name] ?? null,
      getUser: (name) => (name === "membre" && extra.membre ? user(extra.membre) : null),
      getRole: () => (extra.role ? { id: extra.role } : null),
    },
    reply: async (payload) => replies.push(payload.content),
    deferReply: async () => {},
    editReply: async (payload) => replies.push(payload.content),
  });

  await handleWetInteraction(base("ajouter", { raison: "Contournement confirmé par le staff" }, { membre: MEMBER }), null, [guild]);
  assert.match(replies.at(-1), /créé pour/, replies.at(-1));
  const entry = getActiveWetCase(MEMBER);
  assert.ok(entry, "dossier créé sans preuve");
  assert.equal(entry.evidence_url, "");

  replies.length = 0;
  await handleWetInteraction(base("roles", { action: "ajouter" }, { role: "200000000000000088" }), null, [guild]);
  assert.match(replies.at(-1), /Seul l'OWNER technique choisit/);
  await handleWetInteraction({ ...base("x", { id: MEMBER, raison: "Réexamen complet et décision" }), commandName: "unwet" }, null, [guild]);
  assert.match(replies.at(-1), /Seul l'OWNER technique peut lever/);

  // Rang égal ou supérieur : refusé à un rôle autorisé.
  lowTarget.roles.highest.position = 5;
  db.exec("DELETE FROM wet_case_accounts; DELETE FROM wet_cases;");
  await handleWetInteraction(base("ajouter", { raison: "Contournement confirmé par le staff" }, { membre: MEMBER }), null, [guild]);
  assert.match(replies.at(-1), /égal ou supérieur/);
  assert.equal(getActiveWetCase(MEMBER), null);

  assert.equal(setWetOperatorRole({ guildId: GUILD, roleId: OP_ROLE, actorId: OWNER, allowed: false }), true);
  assert.equal(isWetOperator(operator), false);
});

import assert from "node:assert/strict";
import test, { beforeEach } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HER_DB_PATH = join(mkdtempSync(join(tmpdir(), "fwu-weekly-")), "db.sqlite");
const { db } = await import("./database.js");
const weekly = await import("./weekly-leaderboard.js");
const community = await import("./features/community.js");

const GUILD = "100000000000000001";
const OTHER_GUILD = "100000000000000002";
const USER = "200000000000000001";
const OTHER_USER = "200000000000000002";
const CHANNEL = "300000000000000001";
const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const messageId = (n) => String(400000000000000000n + BigInt(n));

beforeEach(() => {
  db.exec(
    "DELETE FROM community_weekly_activity;" +
    "DELETE FROM community_weekly_activity_receipts;" +
    "DELETE FROM community_weekly_voice_presence;" +
    "DELETE FROM community_weekly_badges;" +
    "DELETE FROM community_weekly_badge_finalizations;"
  );
});

test("la semaine commence le lundi à 00:00 UTC", () => {
  assert.equal(weekly.weeklyPeriodKey(Date.parse("2026-11-29T23:59:59.999Z")), "2026-11-23");
  assert.equal(weekly.weeklyPeriodKey(Date.parse("2026-11-30T00:00:00.000Z")), "2026-11-30");
});

test("les messages utiles sont comptés sans conserver le contenu et avec anti-spam", () => {
  assert.equal(weekly.recordWeeklyMessageActivity({
    guildId: GUILD, userId: USER, messageId: messageId(1), content: "Une phrase utile pour la communauté.", now: NOW,
  }), true);
  assert.equal(weekly.recordWeeklyMessageActivity({
    guildId: GUILD, userId: USER, messageId: messageId(1), content: "Une phrase utile pour la communauté.", now: NOW + 30_000,
  }), false, "message dupliqué");
  assert.equal(weekly.recordWeeklyMessageActivity({
    guildId: GUILD, userId: USER, messageId: messageId(2), content: "Un autre message assez long.", now: NOW + 29_999,
  }), false, "cooldown de 30 secondes");
  assert.equal(weekly.recordWeeklyMessageActivity({
    guildId: GUILD, userId: USER, messageId: messageId(3), content: "Un autre message assez long.", now: NOW + 30_000,
  }), true);
  assert.equal(weekly.recordWeeklyMessageActivity({
    guildId: GUILD, userId: USER, messageId: messageId(4), content: "Une phrase utile pour la communauté.", isCommand: true, now: NOW + 60_000,
  }), false, "commandes exclues");
  assert.equal(weekly.recordWeeklyMessageActivity({
    guildId: GUILD, userId: USER, messageId: messageId(5), content: "https://example.com/long-link", now: NOW + 60_000,
  }), false, "liens seuls exclus");
  assert.equal(weekly.recordWeeklyMessageActivity({
    guildId: GUILD, userId: USER, messageId: messageId(6), content: "ok", now: NOW + 60_000,
  }), false, "messages trop courts exclus");
  assert.deepEqual(weekly.getWeeklyLeaderboard(GUILD, "written", NOW), [{ rank: 1, userId: USER, score: 2 }]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM community_weekly_activity_receipts WHERE guild_id=?").get(GUILD).n, 2);
});

test("le plafond quotidien des messages est appliqué même avec des identifiants uniques", () => {
  let accepted = 0;
  for (let i = 1; i <= 121; i++) {
    if (weekly.recordWeeklyMessageActivity({
      guildId: GUILD, userId: USER, messageId: messageId(100 + i),
      content: "Message distinct et suffisamment utile.", now: NOW + (i - 1) * 30_000,
    })) accepted++;
  }
  assert.equal(accepted, 120);
  assert.deepEqual(weekly.getWeeklyLeaderboard(GUILD, "written", NOW), [{ rank: 1, userId: USER, score: 120 }]);
});

test("le vocal exige une minute continue, deux humains et une présence non muette/non sourde", () => {
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW,
  }), false, "démarre la fenêtre de présence");
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW + 30_000,
  }), false, "une demi-minute ne suffit pas");
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW + 60_000,
  }), true);
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW + 60_001,
  }), false, "un seul crédit par minute");
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: false, now: NOW + 90_000,
  }), false, "mute/deaf/AFK réinitialise la présence");
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW + 120_000,
  }), false, "nouvelle présence à confirmer");
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW + 180_000,
  }), true);
  assert.deepEqual(weekly.getWeeklyLeaderboard(GUILD, "voice", NOW), [{ rank: 1, userId: USER, score: 2 }]);
});

test("les transitions vocales réinitialisent immédiatement une session", () => {
  assert.equal(weekly.resetWeeklyVoicePresence(GUILD, USER), false);
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW,
  }), false);
  assert.equal(weekly.resetWeeklyVoicePresence(GUILD, USER), true);
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW + 30_000,
  }), false, "une reconnexion démarre une nouvelle fenêtre");
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW + 90_000,
  }), true, "une minute complète est ensuite requise");
  assert.equal(weekly.getWeeklyLeaderboard(GUILD, "voice", NOW)[0]?.score, 1);
});

test("les sessions vocales périmées ou déplacées repartent de zéro", () => {
  weekly.recordWeeklyVoiceMinute({ guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW });
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: CHANNEL, eligible: true, now: NOW + 120_001,
  }), false, "une interruption supérieure à 90 secondes réinitialise");
  assert.equal(weekly.recordWeeklyVoiceMinute({
    guildId: GUILD, userId: USER, channelId: "300000000000000002", eligible: true, now: NOW + 180_000,
  }), false, "un changement de salon réinitialise");
});

test("événements et contributions exigent une confirmation/validation et sont idempotents", () => {
  assert.equal(weekly.recordWeeklyEventParticipation({
    guildId: GUILD, userId: USER, eventId: "event-2026-11", confirmed: false, now: NOW,
  }), false);
  assert.equal(weekly.recordWeeklyEventParticipation({
    guildId: GUILD, userId: USER, eventId: "event-2026-11", confirmed: true, now: NOW,
  }), true);
  assert.equal(weekly.recordWeeklyEventParticipation({
    guildId: GUILD, userId: USER, eventId: "event-2026-11", confirmed: true, now: NOW + 1,
  }), false);
  assert.equal(weekly.recordWeeklyContribution({
    guildId: GUILD, userId: USER, referenceId: "task-42", approved: false, now: NOW,
  }), false);
  assert.equal(weekly.recordWeeklyContribution({
    guildId: GUILD, userId: USER, referenceId: "task-42", approved: true, now: NOW,
  }), true);
  assert.equal(weekly.recordWeeklyContribution({
    guildId: GUILD, userId: USER, referenceId: "task-42", approved: true, now: NOW + 1,
  }), false);
  assert.deepEqual(weekly.getWeeklyLeaderboard(GUILD, "events", NOW), [{ rank: 1, userId: USER, score: 1 }]);
  assert.deepEqual(weekly.getWeeklyLeaderboard(GUILD, "contribution", NOW), [{ rank: 1, userId: USER, score: 1 }]);
});

test("le classement est limité au top 10, déterministe et isolé par serveur", () => {
  for (let i = 1; i <= 12; i++) {
    for (let n = 0; n < i; n++) {
      weekly.recordWeeklyMessageActivity({
        guildId: GUILD,
        userId: String(500000000000000000n + BigInt(i)),
        messageId: messageId(1000 + i * 200 + n),
        content: "Contribution écrite valide pour la semaine.",
        now: NOW + n * 30_000,
      });
    }
  }
  weekly.recordWeeklyMessageActivity({
    guildId: OTHER_GUILD, userId: USER, messageId: messageId(9000),
    content: "Un score externe ne doit pas apparaître ici.", now: NOW,
  });
  const rows = weekly.getWeeklyLeaderboard(GUILD, "written", NOW, 50);
  assert.equal(rows.length, 10);
  assert.equal(rows[0].score, 12);
  assert.equal(rows[0].userId, "500000000000000012");
  assert.ok(rows.every((row, index) => row.rank === index + 1));
  assert.ok(!rows.some((row) => row.userId === USER));
  assert.deepEqual(weekly.getWeeklyLeaderboard(OTHER_GUILD, "written", NOW).map((row) => row.userId), [USER]);
});

test("handleLevelMessage alimente le classement écrit mais ignore les commandes", async () => {
  const member = { id: USER, roles: { cache: new Map(), add: async () => {} } };
  const message = {
    id: messageId(20),
    guild: { id: "100000000000000021", roles: { cache: new Map() } },
    author: { id: USER, bot: false },
    member,
    content: "Je participe activement à la communauté.",
    channel: { isTextBased: () => true, send: async () => {} },
  };
  await community.handleLevelMessage(message, { random: () => 0, now: NOW });
  assert.equal(weekly.getWeeklyLeaderboard(message.guild.id, "written", NOW)[0]?.score, 1);
  await community.handleLevelMessage({
    ...message,
    id: messageId(21),
    content: "=ban @membre",
  }, { random: () => 0, now: NOW + 60_000, isCommand: true });
  assert.equal(weekly.getWeeklyLeaderboard(message.guild.id, "written", NOW)[0]?.score, 1);
});

test("tickVoiceXp enregistre le vocal éligible sans modifier les règles XP existantes", async () => {
  const mk = (id, voice = {}) => ({
    id, user: { bot: false }, voice,
    roles: { cache: new Map(), add: async () => {} },
  });
  const active = mk(OTHER_USER);
  const muted = mk("200000000000000003", { selfMute: true });
  const channel = {
    id: CHANNEL,
    isVoiceBased: () => true,
    members: new Map([[active.id, active], [muted.id, muted]]),
  };
  const guild = {
    id: "100000000000000022",
    afkChannelId: null,
    channels: { cache: new Map([[CHANNEL, channel]]) },
    roles: { cache: new Map() },
  };
  await community.tickVoiceXp([guild], { now: NOW });
  await community.tickVoiceXp([guild], { now: NOW + 60_000 });
  assert.deepEqual(weekly.getWeeklyLeaderboard(guild.id, "voice", NOW), [
    { rank: 1, userId: OTHER_USER, score: 1 },
  ]);
  assert.equal(db.prepare("SELECT voice_minutes FROM community_levels WHERE guild_id=? AND user_id=?")
    .get(guild.id, muted.id).voice_minutes, 2, "le comportement XP historique reste inchangé");
});


test("les distinctions cosmétiques ne sont attribuées qu'après la clôture, sont idempotentes et isolées par serveur", () => {
  const weekStart = Date.parse("2026-11-23T00:00:00.000Z");
  const activityAt = weekStart + 2 * 86_400_000;
  const graceEndsAt = weekStart + 8 * 86_400_000;
  const third = "200000000000000003";
  const fourth = "200000000000000004";

  for (const referenceId of ["task-a", "task-b", "task-c"]) {
    assert.equal(weekly.recordWeeklyContribution({
      guildId: GUILD, userId: USER, referenceId, approved: true, now: activityAt,
    }), true);
  }
  for (const referenceId of ["task-d", "task-e"]) {
    assert.equal(weekly.recordWeeklyContribution({
      guildId: GUILD, userId: OTHER_USER, referenceId, approved: true, now: activityAt,
    }), true);
  }
  assert.equal(weekly.recordWeeklyContribution({
    guildId: GUILD, userId: third, referenceId: "task-f", approved: true, now: activityAt,
  }), true);
  assert.equal(weekly.recordWeeklyContribution({
    guildId: GUILD, userId: fourth, referenceId: "task-g", approved: true, now: activityAt,
  }), true);
  assert.equal(weekly.recordWeeklyContribution({
    guildId: OTHER_GUILD, userId: USER, referenceId: "task-other-guild", approved: true, now: activityAt,
  }), true);

  assert.equal(weekly.finalizeWeeklyCosmeticAwards(GUILD, graceEndsAt - 1), 0);
  assert.deepEqual(weekly.getWeeklyCosmeticBadges(GUILD, USER), []);

  assert.equal(weekly.finalizeWeeklyCosmeticAwards(GUILD, graceEndsAt), 3);
  assert.deepEqual(weekly.getWeeklyCosmeticBadges(GUILD, USER), [{
    category: "contribution",
    label: "Pilier de la communauté",
    icon: "🤝",
    weekKey: "2026-11-23",
    rank: 1,
    awardedAt: graceEndsAt,
  }]);
  assert.equal(weekly.getWeeklyCosmeticBadges(GUILD, OTHER_USER)[0]?.rank, 2);
  assert.equal(weekly.getWeeklyCosmeticBadges(GUILD, third)[0]?.rank, 3);
  assert.deepEqual(weekly.getWeeklyCosmeticBadges(GUILD, fourth), []);
  assert.deepEqual(weekly.getWeeklyCosmeticBadges(OTHER_GUILD, USER), []);
  assert.equal(weekly.finalizeWeeklyCosmeticAwards(GUILD, graceEndsAt + 1), 0, "une récompense existante ne doit jamais être dupliquée");
  assert.equal(weekly.recordWeeklyContribution({
    guildId: GUILD, userId: fourth, referenceId: "task-late", approved: true, now: activityAt,
  }), true, "une validation arrivée après la clôture reste enregistrée dans son agrégat historique");
  assert.equal(weekly.finalizeWeeklyCosmeticAwards(GUILD, graceEndsAt + 2), 0, "une semaine finalisée ne doit pas être recalculée");
  assert.deepEqual(weekly.getWeeklyCosmeticBadges(GUILD, fourth), [], "une arrivée après la période de grâce ne re-classe pas les récompenses");
});

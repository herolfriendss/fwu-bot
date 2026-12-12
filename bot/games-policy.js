// Her? V4 — règles de jeux et d’événements pures (aucun accès Discord/DB).
export const DICE_MIN_FACES = 2;
export const DICE_MAX_FACES = 100;
export const DICE_MAX_COUNT = 10;
export const COINFLIP_MIN_BET = 10;
export const COINFLIP_MAX_BET = 10_000;
export const COINFLIP_WIN_MULTIPLIER = 1.9;
export const TRIVIA_REWARD = 50;
export const GIVEAWAY_MAX_WINNERS = 10;

/** Borne un entier dans [min,max] en retombant sur la valeur par défaut. */
export function clampInt(raw, min, max, fallback) {
  const value = Math.floor(Number(raw));
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export function rollDice(faces = 6, count = 1, random = Math.random) {
  const sides = clampInt(faces, DICE_MIN_FACES, DICE_MAX_FACES, 6);
  const dice = clampInt(count, 1, DICE_MAX_COUNT, 1);
  const values = Array.from({ length: dice }, () => {
    const roll = Math.min(0.999999, Math.max(0, Number(random()) || 0));
    return 1 + Math.floor(roll * sides);
  });
  return { faces: sides, values, total: values.reduce((sum, value) => sum + value, 0) };
}

export function coinflipResult(random = Math.random) {
  const roll = Math.min(0.999999, Math.max(0, Number(random()) || 0));
  return roll < 0.5 ? "pile" : "face";
}

export function coinflipPlan({ bet, choice = null, random = Math.random } = {}) {
  const rawBet = Math.floor(Number(bet));
  if (!Number.isFinite(rawBet) || rawBet < COINFLIP_MIN_BET) return { allowed: false, reason: "Mise invalide (minimum 10 PND)." };
  const stake = Math.min(COINFLIP_MAX_BET, rawBet);
  const result = coinflipResult(random);
  const picked = choice === "pile" || choice === "face" ? choice : "pile";
  const won = picked === result;
  return {
    allowed: true,
    reason: null,
    bet: stake,
    choice: picked,
    result,
    won,
    payout: won ? Math.floor(stake * COINFLIP_WIN_MULTIPLIER) : 0,
  };
}

export const TRIVIA_QUESTIONS = [
  { question: "Quelle est la capitale de la France ?", choices: ["Lyon", "Paris", "Marseille", "Bordeaux"], answer: 1 },
  { question: "Combien de pattes possède une araignée ?", choices: ["6", "8", "10", "12"], answer: 1 },
  { question: "Quel est le plus grand océan du monde ?", choices: ["Atlantique", "Indien", "Pacifique", "Arctique"], answer: 2 },
  { question: "Quel langage sert à styliser une page web ?", choices: ["HTML", "CSS", "SQL", "Python"], answer: 1 },
  { question: "Combien de joueurs compose une équipe de football sur le terrain ?", choices: ["9", "10", "11", "12"], answer: 2 },
  { question: "Quelle planète est la plus proche du Soleil ?", choices: ["Vénus", "Mercure", "Mars", "Terre"], answer: 1 },
  { question: "Qui a peint la Joconde ?", choices: ["Michel-Ange", "Léonard de Vinci", "Raphaël", "Van Gogh"], answer: 1 },
  { question: "Quel est le symbole chimique de l’or ?", choices: ["Ag", "Au", "Fe", "Cu"], answer: 1 },
  { question: "Combien de minutes dure une partie de football ?", choices: ["60", "80", "90", "120"], answer: 2 },
  { question: "Quel animal est le plus grand du monde ?", choices: ["L’éléphant", "La baleine bleue", "Le requin", "La girafe"], answer: 1 },
  { question: "Quelle est la monnaie du Japon ?", choices: ["Yuan", "Won", "Yen", "Baht"], answer: 2 },
  { question: "Combien de continents y a-t-il ?", choices: ["5", "6", "7", "8"], answer: 2 },
  { question: "Quel est l’organe qui pompe le sang ?", choices: ["Le foie", "Le cœur", "Les poumons", "Les reins"], answer: 1 },
  { question: "Quel est le plus long fleuve de France ?", choices: ["La Seine", "La Loire", "Le Rhône", "La Garonne"], answer: 1 },
  { question: "En quelle année a eu lieu la Révolution française ?", choices: ["1789", "1799", "1804", "1815"], answer: 0 },
  { question: "Quel est le résultat de 7 × 8 ?", choices: ["54", "56", "58", "64"], answer: 1 },
  { question: "Quelle couleur obtient-on en mélangeant bleu et jaune ?", choices: ["Vert", "Orange", "Violet", "Marron"], answer: 0 },
  { question: "Quel est le plus haut sommet du monde ?", choices: ["K2", "Mont Blanc", "Everest", "Kilimandjaro"], answer: 2 },
  { question: "Quel gaz les plantes absorbent-elles ?", choices: ["Oxygène", "Azote", "Dioxyde de carbone", "Hydrogène"], answer: 2 },
  { question: "Combien de côtés possède un hexagone ?", choices: ["5", "6", "7", "8"], answer: 1 },
];

export function pickTriviaQuestion(random = Math.random) {
  const roll = Math.min(0.999999, Math.max(0, Number(random()) || 0));
  return TRIVIA_QUESTIONS[Math.floor(roll * TRIVIA_QUESTIONS.length)];
}

export function checkTriviaAnswer(question, index) {
  return Number(index) === question.answer;
}

/** Tire des gagnants uniques ; l’ordre dépend du générateur injecté. */
export function drawGiveawayWinners(entries, count = 1, random = Math.random) {
  const users = [...new Set((entries ?? []).map((entry) => (typeof entry === "string" ? entry : entry.user_id)).filter(Boolean))];
  const wanted = clampInt(count, 1, GIVEAWAY_MAX_WINNERS, 1);
  for (let i = users.length - 1; i > 0; i--) {
    const roll = Math.min(0.999999, Math.max(0, Number(random()) || 0));
    const j = Math.floor(roll * (i + 1));
    [users[i], users[j]] = [users[j], users[i]];
  }
  return users.slice(0, Math.min(wanted, users.length));
}

function isLeapYear(year) {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [31, 0, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

/** Jour, mois et heure réellement possibles (1900 et 2100 ne sont pas bissextiles, 2000 l'est). */
function calendarPartsOk(year, month, day, hour, minute, second) {
  if (month < 1 || month > 12 || day < 1 || hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) return false;
  return day <= daysInMonth(year, month);
}

// YYYY-MM-DD, avec heure facultative : THH:mm[:ss][.fraction][Z|±hh:mm]
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/i;
const MONTH_NAME = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\b/i;
const MONTH_NUMBER = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function monthFromName(word) {
  return MONTH_NUMBER[word.toLowerCase().slice(0, 3)] ?? null;
}

function finish(date, now) {
  const time = date.getTime();
  if (!Number.isFinite(time) || time < now - 60_000) return null;
  return time;
}

/**
 * Accepte une date ISO ou JJ/MM/AAAA HH:mm (heure locale du serveur).
 * Une date impossible (31/02, 31 avril, 24:00, « Feb 31 ») est refusée :
 * Date() la décalerait au mois ou au jour suivant.
 */
export function parseEventDate(raw, now = Date.now()) {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(text);
  if (french) {
    const day = Number(french[1]);
    const month = Number(french[2]);
    const year = Number(french[3]);
    const hour = french[4] === undefined ? 20 : Number(french[4]);
    const minute = french[5] === undefined ? 0 : Number(french[5]);
    if (!calendarPartsOk(year, month, day, hour, minute, 0)) return null;
    // Heure locale : une heure sautée (passage à l'heure d'été) ne retombe pas sur l'heure suivante.
    const date = new Date(year, month - 1, day, hour, minute, 0, 0);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day || date.getHours() !== hour || date.getMinutes() !== minute) return null;
    return finish(date, now);
  }
  const iso = ISO_DATE.exec(text);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const hour = iso[4] === undefined ? 0 : Number(iso[4]);
    const minute = iso[5] === undefined ? 0 : Number(iso[5]);
    const second = iso[6] === undefined ? 0 : Number(iso[6]);
    if (!calendarPartsOk(year, month, day, hour, minute, second)) return null;
    const date = new Date(text);
    return finish(date, now);
  }
  const named = text.match(MONTH_NAME);
  const date = new Date(text);
  if (!Number.isFinite(date.getTime())) return null;
  if (named) {
    const month = monthFromName(named[1]);
    const before = text.slice(0, named.index).match(/(\d{1,2})\s*$/);
    const after = text.slice(named.index + named[0].length).match(/^\s+(\d{1,2})\b/);
    const day = before ? Number(before[1]) : after ? Number(after[1]) : null;
    const year = Number(text.match(/\b(\d{4})\b/)?.[1]);
    if (day != null && Number.isInteger(year) && !calendarPartsOk(year, month, day, 0, 0, 0)) return null;
    // Le résultat doit redonner le mois et le jour écrits (Feb 31 ne devient pas mars).
    if (date.getMonth() + 1 !== month) return null;
    if (day != null && date.getDate() !== day) return null;
    if (Number.isInteger(year) && date.getFullYear() !== year) return null;
  }
  return finish(date, now);
}

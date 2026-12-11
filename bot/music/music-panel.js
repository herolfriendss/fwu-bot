// Panneau du lecteur (v2) : titre cliquable, barre de progression, titres à suivre et boutons
// (lecture, ❤️ J'aime, playlists, file, volume). Pur : aucun appel Discord ici.
import { EmbedBuilder } from "discord.js";
import { brandEmbed } from "../theme.js";

export const LOOP_LABELS = Object.freeze({ off: "Désactivée", track: "Titre", queue: "File", auto: "Auto (titres proches)" });

export function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  if (!total) return "—";
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
}

/** Texte sans mise en forme Discord (titres venant de YouTube/SoundCloud). */
export const plain = (text, max = 200) => String(text ?? "").replace(/[*_`~|>[\]\\]/g, "").replace(/[\r\n]+/g, " ").trim().slice(0, max);

/** Barre de progression : « 1:23 ▰▰▰▱▱▱ 3:45 » ; flux sans durée : en direct. */
export function progressBar(elapsedSeconds, durationSeconds, width = 16) {
  const duration = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  if (!duration) return "🔴 En direct";
  const elapsed = Math.min(duration, Math.max(0, Math.floor(Number(elapsedSeconds) || 0)));
  const filled = Math.round((elapsed / duration) * width);
  return `\`${elapsed ? formatDuration(elapsed) : "0:00"}\` ${"▰".repeat(filled)}${"▱".repeat(width - filled)} \`${formatDuration(duration)}\``;
}

const button = (id, emoji, style = 2, label = undefined, disabled = false) => ({ type: 2, custom_id: `music:${id}`, emoji: { name: emoji }, style, ...(label ? { label } : {}), disabled });

/**
 * view : { track, queue, volume, loop, filterLabel, paused, radio, elapsed }.
 * Radio : seuls ❤️, playlists et « à suivre » restent (les commandes de la radio sont au staff).
 */
export function buildMusicPanel(view = {}) {
  const track = view.track ?? null;
  const queue = Array.isArray(view.queue) ? view.queue : [];
  const radio = Boolean(view.radio);
  const embed = new EmbedBuilder().setColor(radio ? 0x7c3aed : 0xe21d2f)
    .setTitle(radio ? "📻 Radio 24/7" : !track ? "🎵 Lecteur" : view.paused ? "⏸️ En pause" : "🎵 En cours de lecture");
  if (track) {
    const title = plain(track.title, 200) || "Titre inconnu";
    const link = typeof track.webpageUrl === "string" && /^https:\/\//i.test(track.webpageUrl) ? track.webpageUrl : null;
    const requester = track.requesterId === "radio" ? "Radio" : track.requesterId === "autoplay" ? "Lecture automatique" : track.requesterId ? `<@${track.requesterId}>` : null;
    embed.setDescription([
      `### ${link ? `[${title}](${link})` : title}`,
      track.artist ? `👤 ${plain(track.artist, 100)}` : null,
      "",
      progressBar(view.elapsed, track.duration),
      requester ? `🙋 Demandé par ${requester}` : null,
    ].filter((line) => line !== null).join("\n"));
    if (track.thumbnail) embed.setThumbnail(track.thumbnail);
  } else {
    embed.setDescription("Aucune musique en cours.\nLance un titre avec `/music player play` : un nom, un lien YouTube, SoundCloud ou Spotify.");
  }
  const next = queue.slice(0, 3).map((t, i) => `\`${i + 1}.\` ${plain(t.title, 60)} · ${formatDuration(t.duration)}`);
  embed.addFields({ name: "⏭️ À suivre", value: next.length ? `${next.join("\n")}${queue.length > 3 ? `\n… et ${queue.length - 3} autre(s)` : ""}` : radio ? "Titre suivant choisi par la radio." : "File vide.", inline: false });
  if (!radio) {
    embed.addFields(
      { name: "🔊 Volume", value: `${Math.round((Number(view.volume) || 0) * 100)} %`, inline: true },
      { name: "🔁 Répétition", value: LOOP_LABELS[view.loop] ?? LOOP_LABELS.off, inline: true },
      { name: "🎛️ Effet", value: view.filterLabel || "Aucun", inline: true },
    );
  }
  const totalQueued = queue.reduce((sum, t) => sum + (Number(t.duration) || 0), 0);
  embed.setFooter({ text: `${queue.length} titre(s) en file${totalQueued ? ` · ${formatDuration(totalQueued)}` : ""}${track?.source ? ` · ${plain(track.source, 40)}` : ""}` });
  brandEmbed(embed);
  const social = { type: 1, components: [
    button("like", "❤️", 2, "J'aime", !track),
    button("playlists", "📂", 2, "Playlists"),
    button("queue", "📜", 2, "File"),
    ...(!radio ? [button("voldown", "🔉"), button("volup", "🔊")] : []),
  ] };
  const components = radio ? [social] : [{ type: 1, components: [
    button("pause", view.paused ? "▶️" : "⏸️", 1, undefined, !track),
    button("skip", "⏭️", 2, undefined, !track),
    button("stop", "⏹️", 4),
    button("loop", "🔁", view.loop && view.loop !== "off" ? 3 : 2),
    button("shuffle", "🔀", 2, undefined, queue.length < 2),
  ] }, social];
  return { embeds: [embed], components, allowedMentions: { parse: [] } };
}

/** Pur : liste « File » (15 titres au plus). */
export function queueText(view = {}) {
  const queue = Array.isArray(view.queue) ? view.queue : [];
  const now = view.track ? `▶️ **${plain(view.track.title, 80)}**\n\n` : "";
  const lines = queue.slice(0, 15).map((t, i) => `\`${i + 1}.\` ${plain(t.title, 70)} · ${formatDuration(t.duration)}`);
  return `${now}${lines.length ? `${lines.join("\n")}${queue.length > 15 ? `\n… et ${queue.length - 15} autre(s).` : ""}` : "La file d'attente est vide."}`.slice(0, 1900);
}

/**
 * Pur : menus « Playlists » d'un membre (éphémères, donc à lui seul).
 * add : ajoute le titre en cours (ou crée une playlist) ; play : lance une de ses playlists.
 */
export function playlistMenus(lists, { canAdd = true, liked = "Titres likés" } = {}) {
  const sorted = [...(lists ?? [])].sort((a, b) => (a.name === liked ? -1 : b.name === liked ? 1 : a.name.localeCompare(b.name)));
  const option = (l) => ({ label: `${l.name === liked ? "❤️ " : ""}${l.name}`.slice(0, 100), value: `pl:${l.name}`.slice(0, 100), description: `${l.count} titre(s)` });
  const rows = [];
  if (canAdd) {
    rows.push({ type: 1, components: [{ type: 3, custom_id: "musicpl:add", placeholder: "➕ Ajouter le titre en cours à…", min_values: 1, max_values: 1,
      options: [...sorted.filter((l) => l.name !== liked).slice(0, 24).map(option), { label: "✨ Nouvelle playlist…", value: "new", description: "Choisir un nom" }] }] });
  }
  if (sorted.length) {
    rows.push({ type: 1, components: [{ type: 3, custom_id: "musicpl:play", placeholder: "▶️ Lancer une de mes playlists…", min_values: 1, max_values: 1, options: sorted.slice(0, 25).map(option) }] });
  }
  const content = sorted.length
    ? `📂 **Tes playlists** (${sorted.length})\n${sorted.slice(0, 20).map((l) => `• ${l.name === liked ? "❤️ " : ""}**${plain(l.name, 40)}** — ${l.count} titre(s)`).join("\n")}`
    : `📂 Tu n'as pas encore de playlist. ${canAdd ? "Ajoute le titre en cours ci-dessous, ou appuie sur ❤️ pour remplir tes **Titres likés**." : "Appuie sur ❤️ pendant une musique pour remplir tes **Titres likés**."}`;
  return { content, components: rows, allowedMentions: { parse: [] } };
}

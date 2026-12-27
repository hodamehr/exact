import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { stepBot } from "../shared/bot";
import { ExactGame } from "../shared/engine";
import { toPlayerView } from "../shared/view";
import {
  ALLOWED_PLAYER_COUNTS,
  nextAllowedPlayerCount,
  type Card,
  type ChatMessage,
  type Suit,
} from "../shared/types";
import { findByName, findByToken, loginTelegramPlayer, registerPlayer, renamePlayer } from "./store";
import { loadEnvFile } from "./env";
import {
  handleTelegramUpdate,
  isTelegramWebhook,
  startTelegramBot,
  telegramConfig,
  telegramDisplayName,
  verifyTelegramInitData,
  verifyTelegramWebhook,
} from "./telegram";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
loadEnvFile(ROOT);
const PORT = Number(process.env.PORT ?? 3001);
const DIST = join(ROOT, "dist");

type Client = {
  id: string;
  name: string;
  token: string | null;
  registered: boolean;
  roomCode: string | null;
  socket: WebSocket;
};

type Room = {
  code: string;
  hostId: string;
  playerCount: number;
  rounds: number;
  botsOnly: boolean;
  lobbyFilled: boolean;
  players: { id: string; name: string; isBot: boolean; substituted?: boolean; released?: boolean }[];
  game: ExactGame | null;
  chat: ChatMessage[];
  botTimer: ReturnType<typeof setTimeout> | null;
  trickRevealTimer: ReturnType<typeof setTimeout> | null;
  revealingTrick: boolean;
  revealedTrickKey: string;
  awayTimers: Map<string, ReturnType<typeof setTimeout>>;
};

const BOT_DELAY_MS = Number(process.env.BOT_DELAY_MS ?? 850);
const TRICK_REVEAL_MS = Number(process.env.TRICK_REVEAL_MS ?? 2500);
const DISCONNECT_GRACE_MS = Number(process.env.DISCONNECT_GRACE_MS ?? 8000);

const clients = new Map<WebSocket, Client>();
const rooms = new Map<string, Room>();

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function roomCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 4; i += 1) {
    code += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return rooms.has(code) ? roomCode() : code;
}

function send(socket: WebSocket, payload: unknown) {
  if (socket.readyState === socket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function broadcastRoom(room: Room) {
  if (!room.game) ensurePlayableLobby(room);
  for (const client of clients.values()) {
    if (client.roomCode !== room.code) continue;
    const view = toPlayerView({
      roomCode: room.code,
      hostId: room.hostId,
      you: client.id,
      game: room.game,
      lobbyPlayers: room.players,
      playerCount: room.playerCount,
      rounds: room.rounds,
      chat: room.chat,
      botsOnly: room.botsOnly,
    });
    view.revealingTrick = room.revealingTrick;
    if (room.revealingTrick) {
      view.currentPlayerId = null;
      view.legalCards = [];
    }
    send(client.socket, { type: "state", view });
  }
}

function fillUntil(room: Room, target: number) {
  let n = 1;
  while (room.players.some((player) => player.name === `ربات ${n}`)) n += 1;
  while (room.players.length < target) {
    room.players.push({ id: uid("bot"), name: `ربات ${n}`, isBot: true });
    n += 1;
  }
}

function fillRoomBots(room: Room) {
  fillUntil(room, room.playerCount);
}

function dropLobbyBot(room: Room): boolean {
  for (let index = room.players.length - 1; index >= 0; index -= 1) {
    if (!room.players[index].isBot || room.players[index].substituted) continue;
    room.players.splice(index, 1);
    return true;
  }
  return false;
}

function ensurePlayableLobby(room: Room) {
  if (room.game) return;
  if (room.botsOnly) {
    fillRoomBots(room);
    return;
  }
  if (!room.lobbyFilled) {
    room.players = room.players.filter((player) => !player.isBot || player.substituted);
  }
  while (room.players.length > room.playerCount) {
    if (!dropLobbyBot(room)) break;
  }
  if (ALLOWED_PLAYER_COUNTS.includes(room.players.length)) return;
  if (room.players.length < 3) return;
  const target = nextAllowedPlayerCount(room.players.length, room.playerCount);
  if (target) fillUntil(room, target);
}

function getRoom(client: Client): Room | null {
  if (!client.roomCode) return null;
  return rooms.get(client.roomCode) ?? null;
}

function findRoomByPlayer(playerId: string): Room | null {
  for (const room of rooms.values()) {
    if (room.players.some((player) => player.id === playerId && !player.released)) return room;
  }
  return null;
}

function attachRegistered(
  client: Client,
  player: { id: string; name: string; token: string; username?: string },
) {
  for (const other of clients.values()) {
    if (other !== client && other.id === player.id) {
      other.registered = false;
      other.roomCode = null;
      send(other.socket, { type: "error", error: "این حساب از جای دیگر وارد شد" });
    }
  }
  client.id = player.id;
  client.name = player.name;
  client.token = player.token;
  client.registered = true;
  client.roomCode = null;
  send(client.socket, {
    type: "registered",
    id: player.id,
    name: player.name,
    token: player.token,
    username: player.username ?? null,
  });
}

function restoreSeat(client: Client, roomCode: string) {
  const wanted = roomCode.trim().toUpperCase();
  if (wanted) {
    enterRoom(client, wanted);
    return;
  }
  const seated = findRoomByPlayer(client.id);
  if (seated) {
    client.roomCode = seated.code;
    reclaimSeat(seated, client.id);
    broadcastRoom(seated);
    if (seated.game) pushState(seated);
  }
}

function roomClients(room: Room): Client[] {
  return [...clients.values()].filter(
    (client) => client.roomCode === room.code || room.players.some((player) => player.id === client.id),
  );
}

function clearTrickReveal(room: Room) {
  if (room.trickRevealTimer) clearTimeout(room.trickRevealTimer);
  room.trickRevealTimer = null;
  room.revealingTrick = false;
}

function trickKey(game: ExactGame): string {
  if (!game.lastTrick) return "";
  return game.lastTrick.plays.map((play) => `${play.playerId}:${play.card.suit}:${play.card.rank}`).join("|");
}

function closeRoom(room: Room, message: string) {
  if (room.botTimer) clearTimeout(room.botTimer);
  clearTrickReveal(room);
  clearAwayTimers(room);
  for (const client of roomClients(room)) {
    client.roomCode = null;
    send(client.socket, { type: "closed", error: message });
  }
  rooms.delete(room.code);
}

function playerOnline(playerId: string, roomCode: string): boolean {
  for (const client of clients.values()) {
    if (
      client.id === playerId &&
      client.registered &&
      client.roomCode === roomCode &&
      client.socket.readyState === client.socket.OPEN
    ) {
      return true;
    }
  }
  return false;
}

function clearAwayTimer(room: Room, playerId: string) {
  const timer = room.awayTimers.get(playerId);
  if (!timer) return;
  clearTimeout(timer);
  room.awayTimers.delete(playerId);
}

function clearAwayTimers(room: Room) {
  for (const timer of room.awayTimers.values()) clearTimeout(timer);
  room.awayTimers.clear();
}

function noteRoom(room: Room, text: string) {
  room.chat.push({
    id: uid("msg"),
    playerId: "system",
    name: "میز",
    text,
    at: Date.now(),
  });
  room.chat = room.chat.slice(-80);
}

function transferHostIfNeeded(room: Room) {
  const host = room.players.find((player) => player.id === room.hostId);
  if (host && !host.isBot) return;
  const next = room.players.find((player) => !player.isBot);
  if (next) room.hostId = next.id;
}

function remainingHumans(room: Room) {
  return room.players.filter((player) => !player.isBot);
}

function substituteSeat(room: Room, playerId: string, reason: "left" | "away") {
  const seat = room.players.find((player) => player.id === playerId);
  if (!seat || seat.substituted || (seat.isBot && !seat.substituted)) return;
  if (seat.isBot) return;
  seat.isBot = true;
  seat.substituted = true;
  const gameSeat = room.game?.players.find((player) => player.id === playerId);
  if (gameSeat) {
    gameSeat.isBot = true;
    gameSeat.substituted = true;
  }
  noteRoom(
    room,
    reason === "left"
      ? `${seat.name} خارج شد؛ ربات جای او بازی می‌کند`
      : `${seat.name} قطع شد؛ ربات جای او بازی می‌کند`,
  );
  transferHostIfNeeded(room);
  if (remainingHumans(room).length === 0) {
    closeRoom(room, "بازی بسته شد");
    return;
  }
  if (room.game) pushState(room);
  else broadcastRoom(room);
}

function reclaimSeat(room: Room, playerId: string) {
  clearAwayTimer(room, playerId);
  const seat = room.players.find((player) => player.id === playerId);
  if (!seat?.substituted) return;
  seat.isBot = false;
  seat.substituted = false;
  const gameSeat = room.game?.players.find((player) => player.id === playerId);
  if (gameSeat) {
    gameSeat.isBot = false;
    gameSeat.substituted = false;
  }
  if (room.botTimer && room.game?.currentPlayerId === playerId) {
    clearTimeout(room.botTimer);
    room.botTimer = null;
  }
  noteRoom(room, `${seat.name} برگشت`);
}

function scheduleAway(room: Room, playerId: string) {
  clearAwayTimer(room, playerId);
  room.awayTimers.set(
    playerId,
    setTimeout(() => {
      room.awayTimers.delete(playerId);
      if (!rooms.has(room.code) || playerOnline(playerId, room.code)) return;
      if (room.game) {
        substituteSeat(room, playerId, "away");
        return;
      }
      const seat = room.players.find((player) => player.id === playerId);
      if (!seat) return;
      room.players = room.players.filter((player) => player.id !== playerId);
      const humans = remainingHumans(room);
      if (humans.length === 0) {
        closeRoom(room, "بازی بسته شد");
        return;
      }
      if (room.hostId === playerId) room.hostId = humans[0].id;
      ensurePlayableLobby(room);
      broadcastRoom(room);
    }, DISCONNECT_GRACE_MS),
  );
}

function leaveRoom(
  client: Client,
  dropSeat: boolean,
  release = false,
): { canReturn: boolean; roomCode: string } {
  const room = findRoomByPlayer(client.id) ?? getRoom(client);
  client.roomCode = null;
  if (!room) return { canReturn: false, roomCode: "" };
  const code = room.code;
  clearAwayTimer(room, client.id);
  if (!dropSeat) return { canReturn: false, roomCode: "" };
  if (room.game && release) {
    substituteSeat(room, client.id, "left");
    const seat = room.players.find((player) => player.id === client.id);
    if (seat) seat.released = true;
    return { canReturn: false, roomCode: "" };
  }
  if (room.game || !release) {
    substituteSeat(room, client.id, "left");
    const still = rooms.get(code);
    const canReturn = Boolean(still?.players.some((player) => player.id === client.id && player.substituted && !player.released));
    return { canReturn, roomCode: canReturn ? code : "" };
  }
  room.players = room.players.filter((player) => player.id !== client.id);
  const humans = remainingHumans(room);
  if (humans.length === 0) {
    if (room.botTimer) clearTimeout(room.botTimer);
    clearTrickReveal(room);
    clearAwayTimers(room);
    rooms.delete(room.code);
    return { canReturn: false, roomCode: "" };
  }
  if (room.hostId === client.id) room.hostId = humans[0].id;
  ensurePlayableLobby(room);
  broadcastRoom(room);
  return { canReturn: false, roomCode: "" };
}

function enterRoom(client: Client, code: string): boolean {
  const room = rooms.get(code);
  if (!room) {
    send(client.socket, { type: "error", error: "میز پیدا نشد" });
    return false;
  }
  const seated = room.players.find((player) => player.id === client.id);
  if (seated && !seated.released) {
    client.roomCode = room.code;
    reclaimSeat(room, client.id);
    broadcastRoom(room);
    if (room.game) pushState(room);
    return true;
  }
  if (seated?.released) {
    send(client.socket, { type: "error", error: "بازی این میز شروع شده است" });
    return false;
  }
  if (room.game) {
    send(client.socket, { type: "error", error: "بازی این میز شروع شده است" });
    return false;
  }
  if (room.botsOnly) {
    send(client.socket, { type: "error", error: "این میز فقط با ربات است" });
    return false;
  }
  if (room.players.length >= room.playerCount && !dropLobbyBot(room)) {
    send(client.socket, { type: "error", error: "میز پر است" });
    return false;
  }
  const previous = findRoomByPlayer(client.id);
  if (previous && previous.code !== room.code) leaveRoom(client, true, true);
  room.players.push({ id: client.id, name: client.name, isBot: false });
  client.roomCode = room.code;
  broadcastRoom(room);
  return true;
}

function requireRegistered(client: Client): boolean {
  if (client.registered) return true;
  send(client.socket, { type: "error", error: "اول ثبت‌نام کنید" });
  return false;
}

function currentIsBot(room: Room): boolean {
  if (!room.game?.currentPlayerId) return false;
  return Boolean(room.game.players.find((player) => player.id === room.game?.currentPlayerId)?.isBot);
}

function scheduleBots(room: Room) {
  if (room.botTimer || !room.game || !currentIsBot(room)) return;
  room.botTimer = setTimeout(() => {
    room.botTimer = null;
    if (!room.game) return;
    stepBot(room.game);
    pushState(room);
  }, BOT_DELAY_MS);
}

function pushState(room: Room) {
  const game = room.game;
  const key = game ? trickKey(game) : "";
  if (
    game &&
    (game.phase === "playing" || game.phase === "dealEnd" || game.phase === "gameOver") &&
    game.currentTrick.length === 0 &&
    game.lastTrick &&
    key &&
    room.revealedTrickKey !== key
  ) {
    room.revealedTrickKey = key;
    room.revealingTrick = true;
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    broadcastRoom(room);
    room.trickRevealTimer = setTimeout(() => {
      room.trickRevealTimer = null;
      room.revealingTrick = false;
      broadcastRoom(room);
      scheduleBots(room);
    }, TRICK_REVEAL_MS);
    return;
  }
  broadcastRoom(room);
  scheduleBots(room);
}

function handleMessage(client: Client, raw: string) {
  let message: Record<string, unknown>;
  try {
    message = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    send(client.socket, { type: "error", error: "پیام نامعتبر است" });
    return;
  }

  const type = String(message.type ?? "");

  if (type === "resume") {
    const token = String(message.token ?? "");
    const player = findByToken(token);
    if (!player) {
      send(client.socket, { type: "error", error: "نشست پیدا نشد؛ دوباره ثبت‌نام کنید" });
      return;
    }
    attachRegistered(client, player);
    restoreSeat(client, String(message.room ?? ""));
    return;
  }

  if (type === "telegram") {
    const user = verifyTelegramInitData(String(message.initData ?? ""));
    if (!user) {
      send(client.socket, { type: "error", error: "ورود تلگرام تأیید نشد" });
      return;
    }
    const player = loginTelegramPlayer({
      telegramId: user.id,
      name: telegramDisplayName(user),
      username: user.username,
    });
    attachRegistered(client, player);
    restoreSeat(client, String(message.room ?? ""));
    return;
  }

  if (type === "leave") {
    if (!requireRegistered(client)) return;
    const left = leaveRoom(client, true);
    send(client.socket, { type: "left", roomCode: left.roomCode, canReturn: left.canReturn });
    return;
  }

  if (type === "rename") {
    if (!requireRegistered(client)) return;
    const result = renamePlayer(client.id, String(message.name ?? ""));
    if (!result.ok) {
      send(client.socket, { type: "error", error: result.error });
      return;
    }
    client.name = result.player.name;
    send(client.socket, {
      type: "registered",
      id: client.id,
      name: client.name,
      token: client.token ?? "",
      username: result.player.username ?? null,
    });
    const room = getRoom(client) ?? findRoomByPlayer(client.id);
    if (!room) return;
    const seat = room.players.find((player) => player.id === client.id);
    if (seat) seat.name = client.name;
    room.game?.renamePlayer(client.id, client.name);
    broadcastRoom(room);
    return;
  }

  if (type === "updateSettings") {
    if (!requireRegistered(client)) return;
    const room = getRoom(client);
    if (!room) {
      send(client.socket, { type: "error", error: "اول وارد میز شوید" });
      return;
    }
    if (client.id !== room.hostId) {
      send(client.socket, { type: "error", error: "فقط سازنده میز می‌تواند تنظیمات را عوض کند" });
      return;
    }
    if (room.game) {
      send(client.socket, { type: "error", error: "برای تغییر تنظیمات اول بازی را به انتظار برگردانید" });
      return;
    }
    const playerCount = Number(message.playerCount ?? room.playerCount);
    const rounds = Number(message.rounds ?? room.rounds);
    if (!ALLOWED_PLAYER_COUNTS.includes(playerCount)) {
      send(client.socket, { type: "error", error: "تعداد بازیکن پشتیبانی نمی‌شود" });
      return;
    }
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 8) {
      send(client.socket, { type: "error", error: "تعداد دور نامعتبر است" });
      return;
    }
    const humans = room.players.filter((player) => !player.isBot);
    if (humans.length > playerCount) {
      send(client.socket, { type: "error", error: "تعداد بازیکن از افراد حاضر کمتر است" });
      return;
    }
    room.playerCount = playerCount;
    room.rounds = rounds;
    if (room.players.length > playerCount) {
      room.players = [
        ...humans,
        ...room.players.filter((player) => player.isBot),
      ].slice(0, playerCount);
    }
    ensurePlayableLobby(room);
    broadcastRoom(room);
    return;
  }

  if (type === "resetGame") {
    if (!requireRegistered(client)) return;
    const room = getRoom(client);
    if (!room) {
      send(client.socket, { type: "error", error: "اول وارد میز شوید" });
      return;
    }
    if (client.id !== room.hostId) {
      send(client.socket, { type: "error", error: "فقط سازنده میز می‌تواند بازی را ریست کند" });
      return;
    }
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    clearTrickReveal(room);
    room.revealedTrickKey = "";
    room.game = null;
    room.players = room.players.filter((player) => !player.substituted || playerOnline(player.id, room.code));
    for (const player of room.players) {
      if (player.substituted && playerOnline(player.id, room.code)) reclaimSeat(room, player.id);
    }
    transferHostIfNeeded(room);
    if (remainingHumans(room).length === 0) {
      closeRoom(room, "بازی بسته شد");
      return;
    }
    ensurePlayableLobby(room);
    broadcastRoom(room);
    return;
  }

  if (type === "closeTable") {
    if (!requireRegistered(client)) return;
    const room = getRoom(client);
    if (!room) {
      send(client.socket, { type: "error", error: "اول وارد میز شوید" });
      return;
    }
    const gameOver = room.game?.phase === "gameOver";
    if (client.id !== room.hostId && !gameOver) {
      send(client.socket, { type: "error", error: "فقط سازنده میز می‌تواند بازی را ببندد" });
      return;
    }
    closeRoom(room, gameOver ? "بازی بسته شد" : "میزبان این میز را بست");
    return;
  }

  if (type === "register") {
    const result = registerPlayer(String(message.name ?? ""));
    if (!result.ok) {
      send(client.socket, { type: "error", error: result.error });
      return;
    }
    attachRegistered(client, result.player);
    return;
  }

  if (type === "login") {
    const player = findByName(String(message.name ?? ""));
    if (!player) {
      send(client.socket, { type: "error", error: "این نام ثبت نشده است" });
      return;
    }
    attachRegistered(client, player);
    return;
  }

  if (type === "create") {
    if (!requireRegistered(client)) return;
    const playerCount = Number(message.playerCount ?? 4);
    const rounds = Number(message.rounds ?? 1);
    if (!ALLOWED_PLAYER_COUNTS.includes(playerCount)) {
      send(client.socket, { type: "error", error: "تعداد بازیکن پشتیبانی نمی‌شود" });
      return;
    }
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 8) {
      send(client.socket, { type: "error", error: "تعداد دور نامعتبر است" });
      return;
    }
    leaveRoom(client, true, true);
    const botsOnly = Boolean(message.withBots);
    const room: Room = {
      code: roomCode(),
      hostId: client.id,
      playerCount,
      rounds,
      botsOnly,
      lobbyFilled: botsOnly,
      players: [{ id: client.id, name: client.name, isBot: false }],
      game: null,
      chat: [],
      botTimer: null,
      trickRevealTimer: null,
      revealingTrick: false,
      revealedTrickKey: "",
      awayTimers: new Map(),
    };
    if (botsOnly) fillRoomBots(room);
    else ensurePlayableLobby(room);
    rooms.set(room.code, room);
    client.roomCode = room.code;
    broadcastRoom(room);
    return;
  }

  if (type === "join") {
    if (!requireRegistered(client)) return;
    const code = String(message.code ?? "").trim().toUpperCase();
    enterRoom(client, code);
    return;
  }

  const room = getRoom(client);
  if (!room) {
    send(client.socket, { type: "error", error: "اول وارد میز شوید" });
    return;
  }

  if (type === "fillBots") {
    if (client.id !== room.hostId || room.game) {
      send(client.socket, { type: "error", error: "فقط میزبان می‌تواند ربات اضافه کند" });
      return;
    }
    room.lobbyFilled = true;
    fillRoomBots(room);
    broadcastRoom(room);
    return;
  }

  if (type === "start") {
    if (client.id !== room.hostId) {
      send(client.socket, { type: "error", error: "فقط میزبان بازی را شروع می‌کند" });
      return;
    }
    if (!ALLOWED_PLAYER_COUNTS.includes(room.players.length)) {
      send(client.socket, { type: "error", error: "با این تعداد نمی‌شود بازی کرد" });
      return;
    }
    room.playerCount = room.players.length;
    room.game = new ExactGame(room.players, room.rounds);
    const started = room.game.start();
    if (!started.ok) {
      send(client.socket, { type: "error", error: started.error });
      return;
    }
    pushState(room);
    return;
  }

  if (type === "trump") {
    if (!room.game) return;
    const result = room.game.chooseTrump(client.id, message.suit as Suit);
    if (!result.ok) {
      send(client.socket, { type: "error", error: result.error });
      return;
    }
    pushState(room);
    return;
  }

  if (type === "bid") {
    if (!room.game) return;
    const result = room.game.bid(client.id, Number(message.value));
    if (!result.ok) {
      send(client.socket, { type: "error", error: result.error });
      return;
    }
    pushState(room);
    return;
  }

  if (type === "play") {
    if (!room.game) return;
    if (room.revealingTrick) {
      send(client.socket, { type: "error", error: "اول برنده دست اعلام می‌شود" });
      return;
    }
    const card = message.card as Card;
    const result = room.game.playCard(client.id, card);
    if (!result.ok) {
      send(client.socket, { type: "error", error: result.error });
      return;
    }
    pushState(room);
    return;
  }

  if (type === "nextDeal") {
    if (!room.game) return;
    if (client.id !== room.hostId) {
      send(client.socket, { type: "error", error: "فقط میزبان نوبت پخش بعد را شروع می‌کند" });
      return;
    }
    const result = room.game.continueAfterDeal();
    if (!result.ok) {
      send(client.socket, { type: "error", error: result.error });
      return;
    }
    pushState(room);
    return;
  }

  if (type === "chat") {
    const text = String(message.text ?? "").trim().slice(0, 200);
    if (!text) return;
    room.chat.push({
      id: uid("msg"),
      playerId: client.id,
      name: client.name,
      text,
      at: Date.now(),
    });
    room.chat = room.chat.slice(-80);
    broadcastRoom(room);
  }
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

const GZIP_TYPES = new Set([".html", ".js", ".css", ".svg", ".json", ".txt"]);

function sendFile(
  req: { headers: { [key: string]: string | string[] | undefined } },
  res: { writeHead: (status: number, headers: Record<string, string>) => void; end: (body: Buffer) => void },
  filePath: string,
  cacheControl?: string,
) {
  const ext = extname(filePath);
  const headers: Record<string, string> = {
    "content-type": MIME[ext] ?? "application/octet-stream",
  };
  if (cacheControl) headers["cache-control"] = cacheControl;
  const body = readFileSync(filePath);
  const accept = String(req.headers["accept-encoding"] ?? "");
  if (GZIP_TYPES.has(ext) && accept.includes("gzip")) {
    headers["content-encoding"] = "gzip";
    headers.vary = "Accept-Encoding";
    res.writeHead(200, headers);
    res.end(gzipSync(body));
    return;
  }
  res.writeHead(200, headers);
  res.end(body);
}

function cacheFor(urlPath: string): string | undefined {
  if (urlPath === "/index.html") return "no-store";
  if (
    urlPath.startsWith("/assets/") ||
    urlPath.startsWith("/cards/") ||
    urlPath.startsWith("/fonts/") ||
    urlPath === "/logo.webp"
  ) {
    return "public, max-age=31536000, immutable";
  }
  return undefined;
}

function readBody(req: { on: (event: string, listener: (...args: any[]) => void) => void }): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const server = createServer(async (req, res) => {
  const path = (req.url ?? "/").split("?")[0];

  if (path === "/api/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (path === "/api/config") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(telegramConfig()));
    return;
  }

  if (isTelegramWebhook(path)) {
    if (req.method !== "POST") {
      res.writeHead(405);
      res.end();
      return;
    }
    if (!verifyTelegramWebhook(req.headers["x-telegram-bot-api-secret-token"])) {
      res.writeHead(401);
      res.end();
      return;
    }
    try {
      const update = JSON.parse(await readBody(req)) as Parameters<typeof handleTelegramUpdate>[0];
      await handleTelegramUpdate(update);
      res.writeHead(200);
      res.end("ok");
    } catch {
      res.writeHead(400);
      res.end();
    }
    return;
  }

  if (!existsSync(DIST)) {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("Exact server is running");
    return;
  }

  const urlPath = path === "/" ? "/index.html" : path;
  const filePath = join(DIST, urlPath);
  const isFile = filePath.startsWith(DIST) && existsSync(filePath) && statSync(filePath).isFile();
  if (!isFile) {
    if (path.startsWith("/assets/") || path.startsWith("/cards/") || path.startsWith("/fonts/")) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    sendFile(req, res, join(DIST, "index.html"), "no-store");
    return;
  }
  sendFile(req, res, filePath, cacheFor(urlPath));
});

const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (socket) => {
  const client: Client = {
    id: uid("p"),
    name: "بازیکن",
    token: null,
    registered: false,
    roomCode: null,
    socket,
  };
  clients.set(socket, client);
  send(socket, { type: "welcome", id: client.id });

  socket.on("message", (data) => handleMessage(client, String(data)));
  socket.on("close", () => {
    clients.delete(socket);
    if (!client.registered) return;
    const room = findRoomByPlayer(client.id);
    if (!room || playerOnline(client.id, room.code)) return;
    scheduleAway(room, client.id);
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Exact server http://0.0.0.0:${PORT}`);
  void startTelegramBot();
});

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export type RegisteredPlayer = {
  id: string;
  name: string;
  token: string;
  createdAt: number;
  telegramId?: number;
  username?: string;
};

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DATA_DIR = join(ROOT, "data");
const PLAYERS_FILE = join(DATA_DIR, "players.json");

function loadPlayers(): RegisteredPlayer[] {
  if (!existsSync(PLAYERS_FILE)) return [];
  try {
    return JSON.parse(readFileSync(PLAYERS_FILE, "utf8")) as RegisteredPlayer[];
  } catch {
    return [];
  }
}

function savePlayers(players: RegisteredPlayer[]) {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(PLAYERS_FILE, JSON.stringify(players, null, 2), "utf8");
}

function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, " ");
}

export function findByToken(token: string): RegisteredPlayer | null {
  return loadPlayers().find((player) => player.token === token) ?? null;
}

export function findByName(name: string): RegisteredPlayer | null {
  const key = normalizeName(name).toLocaleLowerCase("fa");
  return loadPlayers().find((player) => player.name.toLocaleLowerCase("fa") === key) ?? null;
}

export function findByTelegramId(telegramId: number): RegisteredPlayer | null {
  return loadPlayers().find((player) => player.telegramId === telegramId) ?? null;
}

export function normalizeTelegramUsername(username?: string): string | undefined {
  const clean = username?.trim().replace(/^@/, "") ?? "";
  return clean ? clean : undefined;
}

export function findByTelegramUsername(username: string): RegisteredPlayer | null {
  const key = normalizeTelegramUsername(username)?.toLocaleLowerCase("en");
  if (!key) return null;
  return loadPlayers().find((player) => player.username?.toLocaleLowerCase("en") === key) ?? null;
}

function uniqueName(base: string, players: RegisteredPlayer[], ignoreId?: string): string {
  const clean = normalizeName(base).slice(0, 24);
  const seed = clean.length >= 2 ? clean : "بازیکن";
  const taken = (name: string) =>
    players.some(
      (player) => player.id !== ignoreId && player.name.toLocaleLowerCase("fa") === name.toLocaleLowerCase("fa"),
    );
  if (!taken(seed)) return seed;
  for (let index = 2; index < 1000; index += 1) {
    const suffix = ` ${index}`;
    const candidate = `${seed.slice(0, 24 - suffix.length)}${suffix}`;
    if (!taken(candidate)) return candidate;
  }
  return `${seed.slice(0, 16)} ${Date.now().toString().slice(-6)}`;
}

export function renamePlayer(
  id: string,
  name: string,
): { ok: true; player: RegisteredPlayer } | { ok: false; error: string } {
  const clean = normalizeName(name);
  if (clean.length < 2) return { ok: false, error: "نام باید حداقل ۲ حرف باشد" };
  if (clean.length > 24) return { ok: false, error: "نام حداکثر ۲۴ حرف است" };
  const players = loadPlayers();
  const current = players.find((player) => player.id === id);
  if (!current) return { ok: false, error: "بازیکن پیدا نشد" };
  const taken = players.find(
    (player) => player.id !== id && player.name.toLocaleLowerCase("fa") === clean.toLocaleLowerCase("fa"),
  );
  if (taken) return { ok: false, error: "این نام قبلاً ثبت شده است" };
  current.name = clean;
  savePlayers(players);
  return { ok: true, player: current };
}

export function registerPlayer(name: string): { ok: true; player: RegisteredPlayer } | { ok: false; error: string } {
  const clean = normalizeName(name);
  if (clean.length < 2) return { ok: false, error: "نام باید حداقل ۲ حرف باشد" };
  if (clean.length > 24) return { ok: false, error: "نام حداکثر ۲۴ حرف است" };
  if (findByName(clean)) return { ok: false, error: "این نام قبلاً ثبت شده است" };
  const player: RegisteredPlayer = {
    id: `u_${Math.random().toString(36).slice(2, 10)}`,
    name: clean,
    token: `t_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`,
    createdAt: Date.now(),
  };
  const players = loadPlayers();
  players.push(player);
  savePlayers(players);
  return { ok: true, player };
}

export function loginTelegramPlayer(options: {
  telegramId: number;
  name: string;
  username?: string;
}): RegisteredPlayer {
  const players = loadPlayers();
  const username = normalizeTelegramUsername(options.username);
  const byId = players.find((player) => player.telegramId === options.telegramId);
  const byUsername = username
    ? players.find((player) => player.username?.toLocaleLowerCase("en") === username.toLocaleLowerCase("en"))
    : undefined;
  const existing =
    byId ??
    (byUsername && (!byUsername.telegramId || byUsername.telegramId === options.telegramId) ? byUsername : undefined);
  if (existing) {
    existing.telegramId = options.telegramId;
    existing.username = username;
    savePlayers(players);
    return existing;
  }
  const player: RegisteredPlayer = {
    id: `u_${Math.random().toString(36).slice(2, 10)}`,
    name: uniqueName(username || options.name || "بازیکن", players),
    token: `t_${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`,
    createdAt: Date.now(),
    telegramId: options.telegramId,
    username,
  };
  players.push(player);
  savePlayers(players);
  return player;
}

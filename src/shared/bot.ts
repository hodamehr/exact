import { legalCardsFor } from "./engine";
import type { ExactGame } from "./engine";
import type { Card, Suit } from "./types";
import { SUITS } from "./types";

function suitStrength(hand: Card[], suit: Suit): number {
  return hand
    .filter((card) => card.suit === suit)
    .reduce((sum, card) => sum + (card.rank >= 11 ? card.rank - 8 : card.rank >= 9 ? 1 : 0), 0);
}

export function botChooseTrump(game: ExactGame, playerId: string): Suit {
  const player = game.players.find((item) => item.id === playerId)!;
  return [...SUITS].sort((a, b) => suitStrength(player.hand, b) - suitStrength(player.hand, a))[0];
}

export function botBid(game: ExactGame, playerId: string): number {
  const player = game.players.find((item) => item.id === playerId)!;
  const trump = game.trump!;
  let estimate = 0;
  for (const card of player.hand) {
    if (card.rank === 14) estimate += 0.9;
    else if (card.rank === 13) estimate += 0.6;
    else if (card.suit === trump && card.rank >= 11) estimate += 0.5;
    else if (card.suit === trump) estimate += 0.2;
  }
  let bid = Math.max(0, Math.min(game.cardsEach, Math.round(estimate)));
  const forbidden = game.forbiddenBidFor(playerId);
  if (forbidden !== null && bid === forbidden) {
    bid = bid < game.cardsEach ? bid + 1 : bid - 1;
  }
  return bid;
}

export function botPlay(game: ExactGame, playerId: string): Card {
  const player = game.players.find((item) => item.id === playerId)!;
  const legal = legalCardsFor(player.hand, game.currentTrick);
  const bid = player.bid ?? 0;
  const needMore = player.taken < bid;
  const sorted = [...legal].sort((a, b) => a.rank - b.rank);
  if (game.currentTrick.length === 0) {
    return needMore ? sorted[sorted.length - 1] : sorted[0];
  }
  if (!needMore) return sorted[0];
  return sorted[sorted.length - 1];
}

export function stepBot(game: ExactGame): boolean {
  if (!game.currentPlayerId) return false;
  const current = game.players.find((player) => player.id === game.currentPlayerId);
  if (!current?.isBot) return false;
  if (game.phase === "trump") {
    game.chooseTrump(current.id, botChooseTrump(game, current.id));
    return true;
  }
  if (game.phase === "bidding") {
    game.bid(current.id, botBid(game, current.id));
    return true;
  }
  if (game.phase === "playing") {
    game.playCard(current.id, botPlay(game, current.id));
    return true;
  }
  return false;
}

export function runBots(game: ExactGame): void {
  let guard = 0;
  while (stepBot(game) && guard < 200) {
    guard += 1;
  }
}

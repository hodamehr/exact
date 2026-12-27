import { sortHand } from "./cards";
import type { ExactGame } from "./engine";
import { ALLOWED_PLAYER_COUNTS, type ChatMessage, type PlayerView } from "./types";

export function toPlayerView(options: {
  roomCode: string;
  hostId: string;
  you: string;
  game: ExactGame | null;
  lobbyPlayers: { id: string; name: string; isBot: boolean }[];
  playerCount: number;
  rounds: number;
  chat: ChatMessage[];
  botsOnly?: boolean;
}): PlayerView {
  const { roomCode, hostId, you, game, lobbyPlayers, playerCount, rounds, chat, botsOnly = false } = options;
  if (!game) {
    return {
      roomCode,
      phase: "lobby",
      playerCount,
      rounds,
      dealNumber: 0,
      totalDeals: rounds * playerCount,
      cardsEach: 0,
      tricksInDeal: 0,
      you,
      hostId,
      queue: [],
      rulerId: null,
      dealerId: null,
      trump: null,
      removedTwoSuits: [],
      currentPlayerId: null,
      forbiddenBid: null,
      players: lobbyPlayers.map((player, seat) => ({
        ...player,
        cardsLeft: 0,
        bid: null,
        taken: 0,
        score: 0,
        seat,
      })),
      hand: [],
      legalCards: [],
      currentTrick: [],
      lastTrick: null,
      revealingTrick: false,
      lastDealScores: null,
      winnerIds: [],
      chat,
      canStart: ALLOWED_PLAYER_COUNTS.includes(lobbyPlayers.length) && you === hostId,
      botsOnly,
    };
  }

  const snap = game.snapshot();
  const youPlayer = snap.players.find((player) => player.id === you);
  return {
    roomCode,
    phase: snap.phase,
    playerCount: snap.playerCount,
    rounds: snap.rounds,
    dealNumber: snap.dealIndex + 1,
    totalDeals: game.totalDeals,
    cardsEach: game.cardsEach,
    tricksInDeal: game.tricksInDeal,
    you,
    hostId,
    queue: snap.queue,
    rulerId: game.rulerId,
    dealerId: game.dealerId,
    trump: snap.trump,
    removedTwoSuits: snap.removedTwoSuits,
    currentPlayerId: snap.currentPlayerId,
    forbiddenBid: game.forbiddenBidFor(you),
    players: snap.players.map((player) => ({
      id: player.id,
      name: player.name,
      isBot: player.isBot,
      substituted: Boolean(player.substituted),
      cardsLeft: player.hand.length,
      bid: player.bid,
      taken: player.taken,
      score: player.score,
      seat: snap.queue.indexOf(player.id),
    })),
    hand: youPlayer ? sortHand(youPlayer.hand) : [],
    legalCards: game.legalCards(you),
    currentTrick: snap.currentTrick,
    lastTrick: snap.lastTrick,
    revealingTrick: false,
    lastDealScores: snap.lastDealScores,
    winnerIds: snap.winnerIds,
    chat,
    canStart: false,
    botsOnly,
  };
}

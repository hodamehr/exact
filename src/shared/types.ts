export const SUITS = ["hearts", "diamonds", "clubs", "spades"] as const;
export type Suit = (typeof SUITS)[number];

export const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const;
export type Rank = (typeof RANKS)[number];

export type Card = {
  suit: Suit;
  rank: Rank;
};

export const PLAYER_TABLE: Record<number, { cardsEach: number; twosRemoved: number }> = {
  3: { cardsEach: 17, twosRemoved: 1 },
  4: { cardsEach: 13, twosRemoved: 0 },
  5: { cardsEach: 10, twosRemoved: 2 },
  6: { cardsEach: 8, twosRemoved: 4 },
  7: { cardsEach: 7, twosRemoved: 3 },
  8: { cardsEach: 6, twosRemoved: 4 },
  10: { cardsEach: 5, twosRemoved: 2 },
  12: { cardsEach: 4, twosRemoved: 4 },
  13: { cardsEach: 4, twosRemoved: 0 },
};

export const ALLOWED_PLAYER_COUNTS = Object.keys(PLAYER_TABLE).map(Number);

export function nextAllowedPlayerCount(count: number, max = 13): number | null {
  return ALLOWED_PLAYER_COUNTS.find((allowed) => allowed >= count && allowed <= max) ?? null;
}

export type Phase =
  | "lobby"
  | "trump"
  | "bidding"
  | "playing"
  | "dealEnd"
  | "gameOver";

export type PlayerInfo = {
  id: string;
  name: string;
  isBot: boolean;
  substituted?: boolean;
};

export type TrickPlay = {
  playerId: string;
  card: Card;
};

export type DealScore = {
  playerId: string;
  bid: number;
  taken: number;
  points: number;
};

export type ChatMessage = {
  id: string;
  playerId: string;
  name: string;
  text: string;
  at: number;
};

export type PublicPlayer = {
  id: string;
  name: string;
  isBot: boolean;
  substituted?: boolean;
  cardsLeft: number;
  bid: number | null;
  taken: number;
  score: number;
  seat: number;
};

export type PlayerView = {
  roomCode: string;
  phase: Phase;
  playerCount: number;
  rounds: number;
  dealNumber: number;
  totalDeals: number;
  cardsEach: number;
  tricksInDeal: number;
  you: string;
  hostId: string;
  queue: string[];
  rulerId: string | null;
  dealerId: string | null;
  trump: Suit | null;
  removedTwoSuits: Suit[];
  currentPlayerId: string | null;
  forbiddenBid: number | null;
  players: PublicPlayer[];
  hand: Card[];
  legalCards: Card[];
  currentTrick: TrickPlay[];
  lastTrick: { winnerId: string; plays: TrickPlay[] } | null;
  revealingTrick: boolean;
  lastDealScores: DealScore[] | null;
  winnerIds: string[];
  chat: ChatMessage[];
  canStart: boolean;
  botsOnly: boolean;
};

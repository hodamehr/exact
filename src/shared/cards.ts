import { RANKS, SUITS, type Card, type Rank, type Suit } from "./types";

export const SUIT_LABEL: Record<Suit, string> = {
  hearts: "دل",
  diamonds: "خشت",
  clubs: "گشنیز",
  spades: "پیک",
};

export const SUIT_SYMBOL: Record<Suit, string> = {
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
  spades: "♠",
};

export function rankLabel(rank: Rank): string {
  if (rank === 14) return "A";
  if (rank === 13) return "K";
  if (rank === 12) return "Q";
  if (rank === 11) return "J";
  return String(rank);
}

export function cardId(card: Card): string {
  return `${card.suit}-${card.rank}`;
}

export function sameCard(a: Card, b: Card): boolean {
  return a.suit === b.suit && a.rank === b.rank;
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank });
    }
  }
  return deck;
}

export function shuffle<T>(items: T[], random = Math.random): T[] {
  const next = [...items];
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return next;
}

export function sortHand(hand: Card[], trump: Suit | null = null): Card[] {
  const suitOrder: Record<Suit, number> = {
    spades: 0,
    hearts: 1,
    clubs: 2,
    diamonds: 3,
  };
  return [...hand].sort((a, b) => {
    if (trump) {
      const aTrump = a.suit === trump ? 0 : 1;
      const bTrump = b.suit === trump ? 0 : 1;
      if (aTrump !== bTrump) return aTrump - bTrump;
    }
    if (a.suit !== b.suit) return suitOrder[a.suit] - suitOrder[b.suit];
    return b.rank - a.rank;
  });
}

export function isRed(suit: Suit): boolean {
  return suit === "hearts" || suit === "diamonds";
}

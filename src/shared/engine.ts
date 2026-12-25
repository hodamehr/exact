import { createDeck, sameCard, shuffle, sortHand } from "./cards";
import {
  ALLOWED_PLAYER_COUNTS,
  PLAYER_TABLE,
  SUITS,
  type Card,
  type DealScore,
  type Phase,
  type PlayerInfo,
  type Suit,
  type TrickPlay,
} from "./types";

export type GameError = { ok: false; error: string };
export type GameOk = { ok: true };
export type GameResult = GameOk | GameError;

type InternalPlayer = PlayerInfo & {
  hand: Card[];
  bid: number | null;
  taken: number;
  score: number;
};

export type GameSnapshot = {
  phase: Phase;
  playerCount: number;
  rounds: number;
  dealIndex: number;
  queue: string[];
  players: InternalPlayer[];
  trump: Suit | null;
  removedTwoSuits: Suit[];
  currentPlayerId: string | null;
  trickLeaderId: string | null;
  currentTrick: TrickPlay[];
  lastTrick: { winnerId: string; plays: TrickPlay[] } | null;
  lastDealScores: DealScore[] | null;
  winnerIds: string[];
};

function fail(error: string): GameError {
  return { ok: false, error };
}

export function tableFor(playerCount: number) {
  const row = PLAYER_TABLE[playerCount];
  if (!row) {
    throw new Error("تعداد بازیکن پشتیبانی نمی‌شود");
  }
  return row;
}

export function forbiddenLastBid(previousSum: number, tricks: number, cardsEach: number): number | null {
  const forbidden = tricks - previousSum;
  if (forbidden >= 0 && forbidden <= cardsEach) return forbidden;
  return null;
}

export function scorePlayer(options: {
  bid: number;
  taken: number;
  isLast: boolean;
  previousBidSum: number;
  tricks: number;
}): number {
  const { bid, taken, isLast, previousBidSum, tricks } = options;
  if (taken > bid) return 0;
  if (taken < bid) return taken;
  const lastGetsBonus = isLast && previousBidSum <= tricks;
  return bid + (lastGetsBonus ? 15 : 10);
}

export function trickWinner(plays: TrickPlay[], trump: Suit): string {
  if (plays.length === 0) throw new Error("دست خالی است");
  const led = plays[0].card.suit;
  const trumps = plays.filter((play) => play.card.suit === trump);
  const pool = trumps.length > 0 ? trumps : plays.filter((play) => play.card.suit === led);
  return pool.reduce((best, play) => (play.card.rank > best.card.rank ? play : best)).playerId;
}

export function legalCardsFor(hand: Card[], currentTrick: TrickPlay[]): Card[] {
  if (currentTrick.length === 0) return [...hand];
  const led = currentTrick[0].card.suit;
  const suited = hand.filter((card) => card.suit === led);
  return suited.length > 0 ? suited : [...hand];
}

export class ExactGame {
  readonly playerCount: number;
  readonly rounds: number;
  readonly cardsEach: number;
  readonly tricksInDeal: number;
  phase: Phase = "lobby";
  dealIndex = 0;
  queue: string[] = [];
  players: InternalPlayer[];
  trump: Suit | null = null;
  removedTwoSuits: Suit[] = [];
  currentPlayerId: string | null = null;
  trickLeaderId: string | null = null;
  currentTrick: TrickPlay[] = [];
  lastTrick: { winnerId: string; plays: TrickPlay[] } | null = null;
  lastDealScores: DealScore[] | null = null;
  winnerIds: string[] = [];
  private random: () => number;

  constructor(players: PlayerInfo[], rounds: number, random = Math.random) {
    if (!ALLOWED_PLAYER_COUNTS.includes(players.length)) {
      throw new Error("تعداد بازیکن پشتیبانی نمی‌شود");
    }
    if (!Number.isInteger(rounds) || rounds < 1) {
      throw new Error("تعداد دور باید حداقل ۱ باشد");
    }
    const table = tableFor(players.length);
    this.playerCount = players.length;
    this.rounds = rounds;
    this.cardsEach = table.cardsEach;
    this.tricksInDeal = table.cardsEach;
    this.random = random;
    this.players = players.map((player) => ({
      ...player,
      hand: [],
      bid: null,
      taken: 0,
      score: 0,
    }));
  }

  get totalDeals(): number {
    return this.rounds * this.playerCount;
  }

  get rulerId(): string | null {
    if (this.queue.length === 0) return null;
    return this.queue[this.dealIndex % this.playerCount];
  }

  get dealerId(): string | null {
    if (this.queue.length === 0) return null;
    const rulerIndex = this.dealIndex % this.playerCount;
    return this.queue[(rulerIndex - 1 + this.playerCount) % this.playerCount];
  }

  renamePlayer(playerId: string, name: string) {
    const player = this.players.find((item) => item.id === playerId);
    if (player) player.name = name;
  }

  start(): GameResult {
    if (this.phase !== "lobby") return fail("بازی شروع شده است");
    this.queue = shuffle(
      this.players.map((player) => player.id),
      this.random,
    );
    this.dealIndex = 0;
    this.beginDeal();
    return { ok: true };
  }

  chooseTrump(playerId: string, suit: Suit): GameResult {
    if (this.phase !== "trump") return fail("الان زمان انتخاب حکم نیست");
    if (playerId !== this.rulerId) return fail("فقط حاکم حکم را انتخاب می‌کند");
    if (!SUITS.includes(suit)) return fail("خال نامعتبر است");
    this.trump = suit;
    this.phase = "bidding";
    this.currentPlayerId = this.rulerId;
    return { ok: true };
  }

  bid(playerId: string, value: number): GameResult {
    if (this.phase !== "bidding") return fail("الان زمان اعلام نیست");
    if (playerId !== this.currentPlayerId) return fail("نوبت شما نیست");
    if (!Number.isInteger(value) || value < 0 || value > this.cardsEach) {
      return fail("عدد اعلام نامعتبر است");
    }
    const forbidden = this.forbiddenBidFor(playerId);
    if (forbidden !== null && value === forbidden) {
      return fail("نفر آخر نمی‌تواند مجموع اعلام‌ها را برابر تعداد دست‌ها کند");
    }
    const player = this.mustPlayer(playerId);
    player.bid = value;
    const next = this.nextInQueue(playerId);
    if (this.players.every((item) => item.bid !== null)) {
      this.phase = "playing";
      this.currentPlayerId = this.rulerId;
      this.trickLeaderId = this.rulerId;
      this.currentTrick = [];
    } else {
      this.currentPlayerId = next;
    }
    return { ok: true };
  }

  playCard(playerId: string, card: Card): GameResult {
    if (this.phase !== "playing") return fail("الان زمان بازی کارت نیست");
    if (playerId !== this.currentPlayerId) return fail("نوبت شما نیست");
    const player = this.mustPlayer(playerId);
    const inHand = player.hand.find((item) => sameCard(item, card));
    if (!inHand) return fail("این کارت در دست شما نیست");
    const legal = legalCardsFor(player.hand, this.currentTrick);
    if (!legal.some((item) => sameCard(item, card))) {
      return fail("باید خال زمینه را بازی کنید");
    }
    player.hand = player.hand.filter((item) => !sameCard(item, card));
    this.currentTrick.push({ playerId, card: inHand });
    if (this.currentTrick.length < this.playerCount) {
      this.currentPlayerId = this.nextInQueue(playerId);
      return { ok: true };
    }
    this.finishTrick();
    return { ok: true };
  }

  continueAfterDeal(): GameResult {
    if (this.phase !== "dealEnd") return fail("نوبت پخش هنوز تمام نشده است");
    if (this.dealIndex + 1 >= this.totalDeals) {
      this.finishGame();
      return { ok: true };
    }
    this.dealIndex += 1;
    this.beginDeal();
    return { ok: true };
  }

  forbiddenBidFor(playerId: string): number | null {
    if (this.phase !== "bidding") return null;
    if (playerId !== this.dealerId) return null;
    const previous = this.bidOrder()
      .slice(0, -1)
      .map((id) => this.mustPlayer(id).bid);
    if (previous.some((bid) => bid === null)) return null;
    const sum = previous.reduce<number>((total, bid) => total + (bid ?? 0), 0);
    return forbiddenLastBid(sum, this.tricksInDeal, this.cardsEach);
  }

  legalCards(playerId: string): Card[] {
    if (this.phase !== "playing" || playerId !== this.currentPlayerId) return [];
    return legalCardsFor(this.mustPlayer(playerId).hand, this.currentTrick);
  }

  snapshot(): GameSnapshot {
    return {
      phase: this.phase,
      playerCount: this.playerCount,
      rounds: this.rounds,
      dealIndex: this.dealIndex,
      queue: [...this.queue],
      players: this.players.map((player) => ({
        ...player,
        hand: [...player.hand],
      })),
      trump: this.trump,
      removedTwoSuits: [...this.removedTwoSuits],
      currentPlayerId: this.currentPlayerId,
      trickLeaderId: this.trickLeaderId,
      currentTrick: this.currentTrick.map((play) => ({ ...play, card: { ...play.card } })),
      lastTrick: this.lastTrick
        ? {
            winnerId: this.lastTrick.winnerId,
            plays: this.lastTrick.plays.map((play) => ({ ...play, card: { ...play.card } })),
          }
        : null,
      lastDealScores: this.lastDealScores ? this.lastDealScores.map((row) => ({ ...row })) : null,
      winnerIds: [...this.winnerIds],
    };
  }

  private beginDeal() {
    const table = tableFor(this.playerCount);
    this.trump = null;
    this.currentTrick = [];
    this.lastTrick = null;
    this.trickLeaderId = null;
    this.removedTwoSuits = shuffle([...SUITS], this.random).slice(0, table.twosRemoved);
    const removed = new Set(this.removedTwoSuits);
    const deck = shuffle(
      createDeck().filter((card) => !(card.rank === 2 && removed.has(card.suit))),
      this.random,
    );
    for (const player of this.players) {
      player.hand = [];
      player.bid = null;
      player.taken = 0;
    }
    for (let i = 0; i < this.cardsEach; i += 1) {
      for (const playerId of this.queue) {
        const card = deck.pop();
        if (!card) throw new Error("ورق کافی نیست");
        this.mustPlayer(playerId).hand.push(card);
      }
    }
    for (const player of this.players) {
      player.hand = sortHand(player.hand);
    }
    this.phase = "trump";
    this.currentPlayerId = this.rulerId;
  }

  private finishTrick() {
    if (!this.trump) throw new Error("حکم مشخص نیست");
    const winnerId = trickWinner(this.currentTrick, this.trump);
    this.mustPlayer(winnerId).taken += 1;
    this.lastTrick = { winnerId, plays: [...this.currentTrick] };
    this.currentTrick = [];
    const handsEmpty = this.players.every((player) => player.hand.length === 0);
    if (handsEmpty) {
      this.finishDeal();
      return;
    }
    this.trickLeaderId = winnerId;
    this.currentPlayerId = winnerId;
  }

  private finishDeal() {
    const order = this.bidOrder();
    const previousBidSum = order
      .slice(0, -1)
      .reduce((sum, id) => sum + (this.mustPlayer(id).bid ?? 0), 0);
    this.lastDealScores = order.map((id, index) => {
      const player = this.mustPlayer(id);
      const bid = player.bid ?? 0;
      const points = scorePlayer({
        bid,
        taken: player.taken,
        isLast: index === order.length - 1,
        previousBidSum,
        tricks: this.tricksInDeal,
      });
      player.score += points;
      return { playerId: id, bid, taken: player.taken, points };
    });
    this.phase = "dealEnd";
    this.currentPlayerId = null;
  }

  private finishGame() {
    const best = Math.max(...this.players.map((player) => player.score));
    this.winnerIds = this.players.filter((player) => player.score === best).map((player) => player.id);
    this.phase = "gameOver";
    this.currentPlayerId = null;
  }

  bidOrder(): string[] {
    const ruler = this.rulerId;
    if (!ruler) return [];
    const start = this.queue.indexOf(ruler);
    return this.queue.map((_, offset) => this.queue[(start + offset) % this.playerCount]);
  }

  private nextInQueue(playerId: string): string {
    const index = this.queue.indexOf(playerId);
    return this.queue[(index + 1) % this.playerCount];
  }

  private mustPlayer(playerId: string): InternalPlayer {
    const player = this.players.find((item) => item.id === playerId);
    if (!player) throw new Error("بازیکن پیدا نشد");
    return player;
  }
}

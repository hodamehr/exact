import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ExactGame,
  forbiddenLastBid,
  legalCardsFor,
  scorePlayer,
  tableFor,
  trickWinner,
} from "./engine";
import type { Card, PlayerInfo } from "./types";

function players(count: number): PlayerInfo[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${index + 1}`,
    name: `بازیکن ${index + 1}`,
    isBot: false,
  }));
}

describe("جدول کارت", () => {
  it("برای ۴، ۷ و ۸ نفر درست است", () => {
    assert.deepEqual(tableFor(4), { cardsEach: 13, twosRemoved: 0 });
    assert.deepEqual(tableFor(7), { cardsEach: 7, twosRemoved: 3 });
    assert.deepEqual(tableFor(8), { cardsEach: 6, twosRemoved: 4 });
  });

  it("بازی ۷ نفره با ۷ کارت پخش می‌شود", () => {
    const game = new ExactGame(players(7), 1, () => 0.4);
    assert.equal(game.start().ok, true);
    assert.equal(game.players.every((player) => player.hand.length === 7), true);
    assert.equal(game.removedTwoSuits.length, 3);
  });
});

describe("محدودیت نفر آخر", () => {
  it("با ۱۰ دست عدد برابر را ممنوع می‌کند", () => {
    assert.equal(forbiddenLastBid(9, 10, 10), 1);
    assert.equal(forbiddenLastBid(10, 10, 10), 0);
    assert.equal(forbiddenLastBid(11, 10, 10), null);
  });
});

describe("امتیاز", () => {
  it("نمونه دفترچه را درست حساب می‌کند", () => {
    assert.equal(scorePlayer({ bid: 5, taken: 5, isLast: false, previousBidSum: 10, tricks: 13 }), 15);
    assert.equal(scorePlayer({ bid: 3, taken: 4, isLast: false, previousBidSum: 10, tricks: 13 }), 0);
    assert.equal(scorePlayer({ bid: 2, taken: 2, isLast: false, previousBidSum: 10, tricks: 13 }), 12);
    assert.equal(scorePlayer({ bid: 4, taken: 2, isLast: true, previousBidSum: 10, tricks: 13 }), 2);
  });

  it("پاداش ۱۵ نفر آخر را فقط با شرط مجموع می‌دهد", () => {
    assert.equal(scorePlayer({ bid: 4, taken: 4, isLast: true, previousBidSum: 10, tricks: 13 }), 19);
    assert.equal(scorePlayer({ bid: 0, taken: 0, isLast: true, previousBidSum: 14, tricks: 13 }), 10);
    assert.equal(scorePlayer({ bid: 0, taken: 0, isLast: false, previousBidSum: 0, tricks: 13 }), 10);
  });
});

describe("بردن دست", () => {
  const trump = "spades" as const;

  it("بالاترین حکم را برنده می‌کند", () => {
    const winner = trickWinner(
      [
        { playerId: "a", card: { suit: "hearts", rank: 14 } },
        { playerId: "b", card: { suit: "spades", rank: 2 } },
        { playerId: "c", card: { suit: "hearts", rank: 13 } },
      ],
      trump,
    );
    assert.equal(winner, "b");
  });

  it("اگر حکم نباشد بالاترین خال زمینه را برنده می‌کند", () => {
    const winner = trickWinner(
      [
        { playerId: "a", card: { suit: "hearts", rank: 9 } },
        { playerId: "b", card: { suit: "clubs", rank: 14 } },
        { playerId: "c", card: { suit: "hearts", rank: 12 } },
      ],
      trump,
    );
    assert.equal(winner, "c");
  });
});

describe("خال اجباری", () => {
  it("اگر خال زمینه را دارد باید همان را بازی کند", () => {
    const hand: Card[] = [
      { suit: "hearts", rank: 5 },
      { suit: "spades", rank: 14 },
    ];
    const legal = legalCardsFor(hand, [{ playerId: "a", card: { suit: "hearts", rank: 9 } }]);
    assert.deepEqual(legal, [{ suit: "hearts", rank: 5 }]);
  });
});

describe("جریان بازی ۴ نفره", () => {
  it("پخش می‌کند، حکم و اعلام را می‌گیرد و نفر آخر را محدود می‌کند", () => {
    const game = new ExactGame(players(4), 1, () => 0.3);
    assert.equal(game.start().ok, true);
    assert.equal(game.phase, "trump");
    assert.equal(game.players.every((player) => player.hand.length === 13), true);
    const ruler = game.rulerId!;
    assert.equal(game.chooseTrump(ruler, "hearts").ok, true);
    const order = game.bidOrder();
    assert.equal(game.bid(order[0], 5).ok, true);
    assert.equal(game.bid(order[1], 3).ok, true);
    assert.equal(game.bid(order[2], 2).ok, true);
    assert.equal(game.forbiddenBidFor(order[3]), 3);
    assert.equal(game.bid(order[3], 3).ok, false);
    assert.equal(game.bid(order[3], 4).ok, true);
    assert.equal(game.phase, "playing");
    assert.equal(game.currentPlayerId, ruler);
  });

  it("در نوبت بعد حاکم عوض می‌شود", () => {
    const game = new ExactGame(players(4), 1, () => 0.2);
    game.start();
    const firstRuler = game.rulerId;
    const nextRuler = game.queue[1];
    game.chooseTrump(firstRuler!, "spades");
    for (const id of game.bidOrder()) {
      const forbidden = game.forbiddenBidFor(id);
      game.bid(id, forbidden === 0 ? 1 : 0);
    }
    while (game.phase === "playing") {
      const id = game.currentPlayerId!;
      game.playCard(id, game.legalCards(id)[0]);
    }
    assert.equal(game.phase, "dealEnd");
    assert.equal(game.continueAfterDeal().ok, true);
    assert.equal(game.rulerId, nextRuler);
    assert.notEqual(game.rulerId, firstRuler);
  });
});

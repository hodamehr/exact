import { botBid, botChooseTrump, botPlay } from "./bot";
import { ExactGame } from "./engine";

const players = [1, 2, 3, 4].map((n) => ({
  id: `p${n}`,
  name: `ربات ${n}`,
  isBot: true,
}));

const game = new ExactGame(players, 1);
game.start();

let steps = 0;
while (game.phase !== "dealEnd" && game.phase !== "gameOver" && steps < 500) {
  const id = game.currentPlayerId;
  if (!id) break;
  if (game.phase === "trump") game.chooseTrump(id, botChooseTrump(game, id));
  else if (game.phase === "bidding") game.bid(id, botBid(game, id));
  else if (game.phase === "playing") game.playCard(id, botPlay(game, id));
  steps += 1;
}

if (game.phase !== "dealEnd" || !game.lastDealScores) {
  throw new Error("شبیه‌سازی نوبت تمام نشد");
}

const taken = game.lastDealScores.reduce((sum, row) => sum + row.taken, 0);
if (taken !== 13) {
  throw new Error(`جمع دست‌ها ${taken} شد`);
}

console.log("simulate ok", {
  steps,
  scores: game.lastDealScores,
  totals: game.players.map((player) => ({ name: player.name, score: player.score })),
});

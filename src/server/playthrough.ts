import WebSocket from "ws";
import type { PlayerView } from "../shared/types";

function waitFor(socket: WebSocket, predicate: (message: any) => boolean, timeout = 5000) {
  return new Promise<any>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout")), timeout);
    const onMessage = (data: WebSocket.RawData) => {
      const message = JSON.parse(String(data));
      if (predicate(message)) {
        clearTimeout(timer);
        socket.off("message", onMessage);
        resolve(message);
      }
    };
    socket.on("message", onMessage);
  });
}

const socket = new WebSocket("ws://localhost:3001/ws");
await new Promise((resolve, reject) => {
  socket.once("open", resolve);
  socket.once("error", reject);
});

let view: PlayerView | null = null;
socket.on("message", (data) => {
  const message = JSON.parse(String(data));
  if (message.type === "state") view = message.view;
});

socket.send(JSON.stringify({ type: "hello", name: "میزبان" }));
socket.send(JSON.stringify({ type: "create", playerCount: 4, rounds: 1 }));
await waitFor(socket, (message) => message.type === "state");
socket.send(JSON.stringify({ type: "fillBots" }));
await waitFor(socket, (message) => message.type === "state" && message.view.players.length === 4);
socket.send(JSON.stringify({ type: "start" }));
await waitFor(socket, (message) => message.type === "state" && message.view.hand.length === 13);

let steps = 0;
while (view && view.phase !== "dealEnd" && view.phase !== "gameOver" && steps < 200) {
  if (view.currentPlayerId !== view.you) {
    await waitFor(
      socket,
      (message) =>
        message.type === "state" &&
        (message.view.currentPlayerId === message.view.you ||
          message.view.phase === "dealEnd" ||
          message.view.phase === "gameOver"),
    );
  }
  if (!view) break;
  if (view.phase === "trump") {
    socket.send(JSON.stringify({ type: "trump", suit: "hearts" }));
  } else if (view.phase === "bidding") {
    const value = view.forbiddenBid === 0 ? 1 : 0;
    socket.send(JSON.stringify({ type: "bid", value }));
  } else if (view.phase === "playing") {
    socket.send(JSON.stringify({ type: "play", card: view.legalCards[0] }));
  }
  await waitFor(socket, (message) => message.type === "state");
  steps += 1;
}

if (!view || view.phase !== "dealEnd" || !view.lastDealScores) {
  throw new Error(`playthrough failed at ${view?.phase}`);
}
const taken = view.lastDealScores.reduce((sum, row) => sum + row.taken, 0);
if (taken !== 13) throw new Error(`taken ${taken}`);
console.log("playthrough ok", { steps, scores: view.lastDealScores });
socket.close();

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import WebSocket from "ws";

function waitFor(socket: WebSocket, predicate: (message: any) => boolean, timeout = 4000) {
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

describe("میز زنده", () => {
  it("میز می‌سازد، با ربات شروع می‌کند و چت را پخش می‌کند", async () => {
    const socket = new WebSocket("ws://localhost:3001/ws");
    await new Promise((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    socket.send(JSON.stringify({ type: "register", name: `تست${Date.now()}` }));
    await waitFor(socket, (message) => message.type === "registered");
    socket.send(JSON.stringify({ type: "create", playerCount: 4, rounds: 1 }));
    const created = await waitFor(socket, (message) => message.type === "state" && message.view.phase === "lobby");
    assert.equal(created.view.playerCount, 4);
    socket.send(JSON.stringify({ type: "fillBots" }));
    const filled = await waitFor(socket, (message) => message.type === "state" && message.view.players.length === 4);
    assert.equal(filled.view.canStart, true);
    socket.send(JSON.stringify({ type: "start" }));
    const started = await waitFor(
      socket,
      (message) => message.type === "state" && message.view.phase !== "lobby",
    );
    assert.equal(started.view.hand.length, 13);
    socket.send(JSON.stringify({ type: "chat", text: "کل کل" }));
    const chatted = await waitFor(
      socket,
      (message) => message.type === "state" && message.view.chat.some((item: { text: string }) => item.text === "کل کل"),
    );
    assert.equal(chatted.view.chat.at(-1).text, "کل کل");
    socket.close();
  });
});

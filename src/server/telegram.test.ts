import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { normalizeRoomCode } from "../shared/room";
import { telegramConfig } from "./telegram";

describe("کد میز تلگرام", () => {
  it("کد دعوت را از startapp می‌خواند", () => {
    assert.equal(normalizeRoomCode("ab12"), "AB12");
    assert.equal(normalizeRoomCode("QAHM"), "QAHM");
    assert.equal(normalizeRoomCode("xyz"), "");
  });

  it("لینک دعوت تلگرام را با نام ربات می‌سازد", () => {
    const config = telegramConfig();
    assert.equal(config.telegramBot, "ExactPlayBot");
    assert.equal(config.telegramApp, "play");
  });
});

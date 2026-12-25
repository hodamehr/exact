import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import { normalizeRoomCode } from "../shared/room";
import { telegramConfig, telegramDisplayName, verifyTelegramInitData } from "./telegram";

function signInitData(fields: Record<string, string>, botToken: string): string {
  const params = new URLSearchParams(fields);
  const dataCheckString = [...params.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  params.set("hash", createHmac("sha256", secret).update(dataCheckString).digest("hex"));
  return params.toString();
}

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

  it("ورود مینی‌اپ را با آیدی عددی تلگرام تأیید می‌کند", () => {
    const previous = process.env.BOT_TOKEN;
    process.env.BOT_TOKEN = "123456:TESTTOKEN";
    try {
      const initData = signInitData(
        {
          auth_date: String(Math.floor(Date.now() / 1000)),
          user: JSON.stringify({ id: 4242, first_name: "هدا", username: "hoda" }),
        },
        "123456:TESTTOKEN",
      );
      const user = verifyTelegramInitData(initData);
      assert.equal(user?.id, 4242);
      assert.equal(user?.username, "hoda");
      assert.equal(telegramDisplayName(user!), "hoda");
      assert.equal(verifyTelegramInitData(`${initData}&extra=1`), null);
    } finally {
      if (previous === undefined) delete process.env.BOT_TOKEN;
      else process.env.BOT_TOKEN = previous;
    }
  });

  it("اگر یوزرنیم نباشد باز هم با آیدی وارد می‌شود", () => {
    const previous = process.env.BOT_TOKEN;
    process.env.BOT_TOKEN = "123456:TESTTOKEN";
    try {
      const initData = signInitData(
        {
          auth_date: String(Math.floor(Date.now() / 1000)),
          user: JSON.stringify({ id: 77, first_name: "سارا" }),
        },
        "123456:TESTTOKEN",
      );
      const user = verifyTelegramInitData(initData);
      assert.equal(user?.id, 77);
      assert.equal(user?.username, undefined);
      assert.equal(telegramDisplayName(user!), "سارا");
    } finally {
      if (previous === undefined) delete process.env.BOT_TOKEN;
      else process.env.BOT_TOKEN = previous;
    }
  });
});

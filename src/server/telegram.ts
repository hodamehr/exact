import { normalizeRoomCode } from "../shared/room";

type TelegramUser = {
  id: number;
  is_bot?: boolean;
  first_name?: string;
};

type TelegramChat = {
  id: number;
  type: string;
};

type TelegramMessage = {
  message_id: number;
  from?: TelegramUser;
  chat: TelegramChat;
  text?: string;
};

type TelegramUpdate = {
  update_id: number;
  message?: TelegramMessage;
};

type TelegramApiResult<T> = {
  ok: boolean;
  result?: T;
  description?: string;
};

export type TelegramPublicConfig = {
  telegramBot: string | null;
  telegramApp: string | null;
};

const token = () => process.env.BOT_TOKEN?.trim() ?? "";

let botUsername = "";
let polling = false;

export function telegramConfig(): TelegramPublicConfig {
  return {
    telegramBot: botUsername || process.env.TELEGRAM_BOT_USERNAME?.trim() || "ExactPlayBot",
    telegramApp: process.env.TELEGRAM_APP_NAME?.trim() || "play",
  };
}

export function publicAppUrl(): string {
  const explicit = process.env.PUBLIC_APP_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const railway = process.env.RAILWAY_PUBLIC_DOMAIN?.trim();
  if (railway) return `https://${railway.replace(/\/$/, "")}`;
  return "";
}

async function telegramApi<T>(method: string, body?: Record<string, unknown>): Promise<T> {
  const botToken = token();
  if (!botToken) throw new Error("BOT_TOKEN is missing");
  const response = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
  });
  const data = (await response.json()) as TelegramApiResult<T>;
  if (!data.ok || data.result === undefined) {
    throw new Error(data.description || `Telegram ${method} failed`);
  }
  return data.result;
}

function playUrl(room = ""): string {
  const base = publicAppUrl();
  if (!base) return "";
  return room ? `${base}/join/${room}` : base;
}

function inviteText(room: string): string {
  if (room) {
    return `دوستتان شما را به میز ${room} دعوت کرده است.\nدکمه بازی را بزنید تا وارد همین میز شوید.`;
  }
  return "اگزکت\nدقیق بگو، دقیق بگیر\n\nدکمه بازی را بزنید تا میز بسازید یا به میز دوستتان بپیوندید.";
}

async function sendPlayMessage(chatId: number, room: string) {
  const url = playUrl(room);
  if (!url) {
    await telegramApi("sendMessage", {
      chat_id: chatId,
      text: "آدرس عمومی بازی هنوز تنظیم نشده است.",
    });
    return;
  }
  await telegramApi("sendMessage", {
    chat_id: chatId,
    text: inviteText(room),
    reply_markup: {
      inline_keyboard: [[{ text: "بازی", web_app: { url } }]],
    },
  });
}

export async function handleTelegramUpdate(update: TelegramUpdate) {
  const message = update.message;
  if (!message?.text || message.from?.is_bot) return;
  const text = message.text.trim();
  if (!text.startsWith("/start")) return;
  const payload = text.slice("/start".length).trim().split(/\s+/)[0] ?? "";
  const room = normalizeRoomCode(payload.replace(/^join[_-]?/i, ""));
  await sendPlayMessage(message.chat.id, room);
}

export function isTelegramWebhook(path: string): boolean {
  return path === "/telegram/webhook";
}

export function verifyTelegramWebhook(secretHeader: string | string[] | undefined): boolean {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!secret) return true;
  return secretHeader === secret;
}

async function configureBot() {
  const me = await telegramApi<{ username?: string }>("getMe");
  botUsername = me.username ?? "";
  const appUrl = publicAppUrl();
  await telegramApi("setMyCommands", {
    commands: [{ command: "start", description: "باز کردن بازی اگزکت" }],
  });
  if (!appUrl) return;
  await telegramApi("setChatMenuButton", {
    menu_button: {
      type: "web_app",
      text: "بازی",
      web_app: { url: appUrl },
    },
  });
}

async function startPolling() {
  if (polling) return;
  polling = true;
  await telegramApi("deleteWebhook", { drop_pending_updates: false });
  let offset = 0;
  console.log("Telegram bot polling started");
  while (polling) {
    try {
      const updates = await telegramApi<TelegramUpdate[]>("getUpdates", {
        timeout: 25,
        offset,
        allowed_updates: ["message"],
      });
      for (const update of updates) {
        offset = update.update_id + 1;
        await handleTelegramUpdate(update);
      }
    } catch (error) {
      console.error("Telegram polling error", error instanceof Error ? error.message : error);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

async function startWebhook() {
  const appUrl = publicAppUrl();
  const webhookUrl = `${appUrl}/telegram/webhook`;
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  await telegramApi("setWebhook", {
    url: webhookUrl,
    allowed_updates: ["message"],
    drop_pending_updates: false,
    ...(secret ? { secret_token: secret } : {}),
  });
  console.log(`Telegram webhook ${webhookUrl}`);
}

export async function startTelegramBot() {
  if (!token()) return;
  try {
    await configureBot();
    if (publicAppUrl().startsWith("https://")) {
      await startWebhook();
      return;
    }
    void startPolling();
  } catch (error) {
    console.error("Telegram bot failed to start", error instanceof Error ? error.message : error);
  }
}

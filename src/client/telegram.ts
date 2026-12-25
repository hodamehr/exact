import { normalizeRoomCode } from "../shared/room";

type TelegramWebApp = {
  ready: () => void;
  expand: () => void;
  openTelegramLink?: (url: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
  };
  initData?: string;
  initDataUnsafe?: {
    start_param?: string;
    user?: {
      first_name?: string;
      last_name?: string;
      username?: string;
    };
  };
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function setupTelegram(): string | null {
  const app = window.Telegram?.WebApp;
  if (!app) return null;
  app.ready();
  app.expand();
  const user = app.initDataUnsafe?.user;
  if (!user) return null;
  if (user.username) return user.username;
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
  return name || null;
}

export function telegramInitData(): string {
  return window.Telegram?.WebApp?.initData?.trim() ?? "";
}

export function telegramStartRoom(): string {
  const fromApp = normalizeRoomCode(window.Telegram?.WebApp?.initDataUnsafe?.start_param);
  if (fromApp) return fromApp;
  return normalizeRoomCode(new URLSearchParams(location.search).get("tgWebAppStartParam"));
}

export function shareTelegramLink(link: string, text: string): boolean {
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`;
  const app = window.Telegram?.WebApp;
  if (app?.openTelegramLink) {
    app.openTelegramLink(shareUrl);
    return true;
  }
  return false;
}

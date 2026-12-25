import { normalizeRoomCode } from "../shared/room";

type TelegramWebApp = {
  ready: () => void;
  expand: () => void;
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
  const name = [user.first_name, user.last_name].filter(Boolean).join(" ").trim();
  return name || user.username || null;
}

export function telegramStartRoom(): string {
  const fromApp = normalizeRoomCode(window.Telegram?.WebApp?.initDataUnsafe?.start_param);
  if (fromApp) return fromApp;
  return normalizeRoomCode(new URLSearchParams(location.search).get("tgWebAppStartParam"));
}

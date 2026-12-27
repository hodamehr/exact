import { FormEvent, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { cardId, isRed, sortHand, SUIT_LABEL, SUIT_SYMBOL } from "../shared/cards";
import { ALLOWED_PLAYER_COUNTS, PLAYER_TABLE, SUITS, type Card, type PlayerView } from "../shared/types";
import { CardFace } from "./CardFace";
import { fa } from "./fa";
import { normalizeRoomCode } from "../shared/room";
import { confirmAction, setupTelegram, shareTelegramLink, telegramInitData, telegramStartRoom } from "./telegram";
import { loadPrefs, playTurnSound, savePrefs, vibrateTurn, type PersonalPrefs } from "./prefs";
import { Rules } from "./Rules";
import { Icon } from "./Icon";

type ServerMessage =
  | { type: "welcome"; id: string }
  | { type: "registered"; id: string; name: string; token: string; username?: string | null }
  | { type: "state"; view: PlayerView }
  | { type: "left"; roomCode?: string; canReturn?: boolean }
  | { type: "closed"; error: string }
  | { type: "error"; error: string };

const TOKEN_KEY = "exact.token";
const RETURN_KEY = "exact.returnRoom";
const LEFT_KEY = "exact.leftRoom";

function wsUrl(): string {
  const protocol = location.protocol === "https:" ? "wss" : "ws";
  return `${protocol}://${location.host}/ws`;
}

function roomFromUrl(): string {
  const path = location.pathname.match(/\/join\/([A-Za-z0-9]{4})\/?$/i);
  if (path) return path[1].toUpperCase();
  if (sessionStorage.getItem(LEFT_KEY)) return "";
  const start = telegramStartRoom();
  if (start) return start;
  const query = normalizeRoomCode(new URLSearchParams(location.search).get("room"));
  if (query) return query;
  const hash = location.hash.replace(/^#\/?/, "");
  const hashRoom = hash.match(/^(?:join\/|room=)?([A-Za-z0-9]{4})$/i);
  return hashRoom ? hashRoom[1].toUpperCase() : "";
}

function codeFromJoinInput(value: string): string {
  const text = value.trim();
  const fromStart = text.match(/startapp=([A-Za-z0-9]{4})/i);
  if (fromStart) return fromStart[1].toUpperCase();
  const fromJoin = text.match(/\/join\/([A-Za-z0-9]{4})/i);
  if (fromJoin) return fromJoin[1].toUpperCase();
  const fromRoom = text.match(/[?&#]room=([A-Za-z0-9]{4})/i);
  if (fromRoom) return fromRoom[1].toUpperCase();
  return normalizeRoomCode(text);
}

function fanRotate(index: number, count: number): number {
  if (count <= 1) return 0;
  const mid = (count - 1) / 2;
  const maxSpread = count >= 15 ? 7 : count >= 10 ? 8 : count >= 6 ? 10 : 9;
  return ((index - mid) / mid) * maxSpread;
}

function inviteLink(code: string, telegramBot: string, telegramApp: string): string {
  if (telegramBot) {
    const app = telegramApp ? `/${telegramApp}` : "";
    return `https://t.me/${telegramBot}${app}?startapp=${code}`;
  }
  return `${location.origin}/join/${code}`;
}

export function App() {
  const telegramName = useMemo(() => setupTelegram(), []);
  const telegramAuth = useMemo(() => telegramInitData(), []);
  const [name, setName] = useState(telegramName ?? "");
  const [telegramAuthFailed, setTelegramAuthFailed] = useState(false);
  const [telegramBot, setTelegramBot] = useState("ExactPlayBot");
  const [telegramApp, setTelegramApp] = useState("play");
  const [playerName, setPlayerName] = useState("");
  const [telegramUsername, setTelegramUsername] = useState("");
  const [connected, setConnected] = useState(false);
  const [view, setView] = useState<PlayerView | null>(null);
  const [error, setError] = useState("");
  const [joinCode, setJoinCode] = useState(roomFromUrl);
  const [returnRoom, setReturnRoom] = useState(() => sessionStorage.getItem(RETURN_KEY) ?? "");
  const [copied, setCopied] = useState(false);
  const [joinNotice, setJoinNotice] = useState("");
  const seenPlayersRef = useRef<string[]>([]);
  const [homeStep, setHomeStep] = useState<"menu" | "create" | "join">("menu");
  const [showSettings, setShowSettings] = useState(false);
  const [settingsTab, setSettingsTab] = useState<"personal" | "table">("personal");
  const [showRules, setShowRules] = useState(false);
  const [settingsCount, setSettingsCount] = useState(4);
  const [settingsRounds, setSettingsRounds] = useState(1);
  const [prefs, setPrefs] = useState<PersonalPrefs>(loadPrefs);
  const [displayName, setDisplayName] = useState("");
  const [selectedCard, setSelectedCard] = useState<string | null>(null);
  const [playPending, setPlayPending] = useState(false);
  const invitedRoom = roomFromUrl();
  const autoJoinRef = useRef(false);
  const [playerCount, setPlayerCount] = useState(4);
  const [rounds, setRounds] = useState(1);
  const [playWithBots, setPlayWithBots] = useState(false);
  const [chatText, setChatText] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [seenChatCount, setSeenChatCount] = useState(0);
  const [showForbiddenHelp, setShowForbiddenHelp] = useState(false);
  const socketRef = useRef<WebSocket | null>(null);
  const chatLogRef = useRef<HTMLDivElement | null>(null);
  const playersStripRef = useRef<HTMLElement | null>(null);
  const handCountRef = useRef<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const nameRef = useRef(name);
  const pendingRef = useRef<
    | { type: "create"; playerCount: number; rounds: number; withBots: boolean }
    | { type: "join"; code: string }
    | null
  >(null);
  const recoverSessionRef = useRef(false);
  nameRef.current = name;

  useEffect(() => {
    void fetch("/api/config")
      .then((response) => response.json())
      .then((config: { telegramBot?: string | null; telegramApp?: string | null }) => {
        setTelegramBot(config.telegramBot || "ExactPlayBot");
        setTelegramApp(config.telegramApp || "play");
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let stopped = false;
    let retryTimer = 0;
    let socket: WebSocket | null = null;

    const connect = () => {
      socket = new WebSocket(wsUrl());
      socketRef.current = socket;
      socket.onopen = () => {
        setConnected(true);
        const token = localStorage.getItem(TOKEN_KEY);
        if (telegramAuth) {
          socket?.send(JSON.stringify({ type: "telegram", initData: telegramAuth, room: roomFromUrl() }));
          return;
        }
        if (token) socket?.send(JSON.stringify({ type: "resume", token, room: roomFromUrl() }));
      };
      socket.onclose = () => {
        setConnected(false);
        if (!stopped) retryTimer = window.setTimeout(connect, 1200);
      };
      socket.onerror = () => socket?.close();
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as ServerMessage;
        if (message.type === "registered") {
          localStorage.setItem(TOKEN_KEY, message.token);
          setPlayerName(message.name);
          setName(message.name);
          setDisplayName(message.name);
          setTelegramUsername(message.username ?? "");
          setTelegramAuthFailed(false);
          recoverSessionRef.current = false;
          const pending = pendingRef.current;
          pendingRef.current = null;
          if (pending?.type === "create") {
            socket?.send(
              JSON.stringify({
                type: "create",
                playerCount: pending.playerCount,
                rounds: pending.rounds,
                withBots: pending.withBots,
              }),
            );
          }
          if (pending?.type === "join") {
            socket?.send(JSON.stringify({ type: "join", code: pending.code }));
          }
        }
        if (message.type === "state") {
          setView(message.view);
          setReturnRoom("");
          sessionStorage.removeItem(RETURN_KEY);
          sessionStorage.removeItem(LEFT_KEY);
          setSettingsCount(message.view.playerCount);
          setSettingsRounds(message.view.rounds);
          const nextHandCount = message.view.hand.length;
          const playedAccepted =
            handCountRef.current !== null && nextHandCount < handCountRef.current;
          handCountRef.current = nextHandCount;
          const trickCollected =
            message.view.phase === "playing" &&
            message.view.you === message.view.currentPlayerId &&
            !message.view.revealingTrick &&
            message.view.currentTrick.length === 0;
          if (
            playedAccepted ||
            trickCollected ||
            message.view.phase !== "playing" ||
            message.view.you !== message.view.currentPlayerId ||
            message.view.revealingTrick
          ) {
            setPlayPending(false);
          }
        }
        if (message.type === "left" || message.type === "closed") {
          setView(null);
          setPlayPending(false);
          handCountRef.current = null;
          setShowSettings(false);
          setShowRules(false);
          setShowForbiddenHelp(false);
          setJoinNotice("");
          setHomeStep("menu");
          const code = message.type === "left" && message.canReturn ? message.roomCode ?? "" : "";
          setReturnRoom(code);
          if (code) sessionStorage.setItem(RETURN_KEY, code);
          else sessionStorage.removeItem(RETURN_KEY);
          sessionStorage.setItem(LEFT_KEY, "1");
          history.replaceState(null, "", "/");
          if (message.type === "closed") setError(message.error);
        }
        if (message.type === "error") {
          if (message.error === "نشست پیدا نشد؛ دوباره ثبت‌نام کنید") {
            localStorage.removeItem(TOKEN_KEY);
            setPlayerName("");
            setView(null);
            setError("");
            if (telegramAuth) {
              recoverSessionRef.current = true;
              socket?.send(JSON.stringify({ type: "telegram", initData: telegramAuth, room: roomFromUrl() }));
              return;
            }
            const autoName = (telegramName || nameRef.current).trim();
            if (autoName.length >= 2) {
              recoverSessionRef.current = true;
              socket?.send(JSON.stringify({ type: "register", name: autoName }));
            }
            return;
          }
          if (message.error === "ورود تلگرام تأیید نشد") {
            setTelegramAuthFailed(true);
            setError("");
            const token = localStorage.getItem(TOKEN_KEY);
            if (token) socket?.send(JSON.stringify({ type: "resume", token, room: roomFromUrl() }));
            return;
          }
          if ((pendingRef.current || recoverSessionRef.current) && message.error === "این نام قبلاً ثبت شده است") {
            socket?.send(JSON.stringify({ type: "login", name: nameRef.current }));
            return;
          }
          recoverSessionRef.current = false;
          pendingRef.current = null;
          setPlayPending(false);
          setError(message.error);
          if (message.error === "میز پیدا نشد") {
            setView(null);
            setReturnRoom("");
            sessionStorage.removeItem(RETURN_KEY);
            history.replaceState(null, "", "/");
          }
        }
      };
    };

    connect();
    return () => {
      stopped = true;
      window.clearTimeout(retryTimer);
      socket?.close();
    };
  }, []);

  useEffect(() => {
    const log = chatLogRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [view?.chat.length, chatOpen]);

  useEffect(() => {
    if (chatOpen) setSeenChatCount(view?.chat.length ?? 0);
  }, [chatOpen, view?.chat.length]);

  useEffect(() => {
    if (!view) {
      setChatOpen(false);
      setSeenChatCount(0);
    }
  }, [view]);

  useEffect(() => {
    if (!view?.roomCode) return;
    history.replaceState(null, "", `/join/${view.roomCode}`);
  }, [view?.roomCode]);

  useEffect(() => {
    if (autoJoinRef.current) return;
    if (!connected || !playerName || !invitedRoom || view) return;
    autoJoinRef.current = true;
    send({ type: "join", code: invitedRoom });
  }, [connected, playerName, invitedRoom, view]);

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  useEffect(() => {
    const lobby = view?.phase === "lobby";
    document.body.style.background = lobby ? "#f5f1e8" : "";
    document.documentElement.style.background = lobby ? "#f5f1e8" : "";
    return () => {
      document.body.style.background = "";
      document.documentElement.style.background = "";
    };
  }, [view?.phase]);

  useEffect(() => {
    if (!view || view.currentPlayerId !== view.you) return;
    if (view.phase !== "playing" && view.phase !== "bidding" && view.phase !== "trump") return;
    if (prefs.vibrate) vibrateTurn();
    if (prefs.sound) playTurnSound();
  }, [view?.currentPlayerId, view?.phase, view?.you, prefs.sound, prefs.vibrate]);

  useEffect(() => {
    setSelectedCard(null);
  }, [view?.currentPlayerId, view?.phase, view?.currentTrick.length]);

  useEffect(() => {
    if (view?.phase !== "bidding" || view.forbiddenBid === null || view.you !== view.currentPlayerId) {
      setShowForbiddenHelp(false);
    }
  }, [view?.phase, view?.forbiddenBid, view?.you, view?.currentPlayerId]);

  useEffect(() => {
    const strip = playersStripRef.current;
    if (!strip || !view?.currentPlayerId || view.revealingTrick) return;
    const active = strip.querySelector<HTMLElement>(".seat.active");
    active?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [view?.currentPlayerId, view?.phase, view?.revealingTrick]);

  useEffect(() => {
    if (!view || view.phase !== "lobby") {
      seenPlayersRef.current = view?.players.map((player) => player.id) ?? [];
      if (!view) setJoinNotice("");
      return;
    }
    const previous = seenPlayersRef.current;
    const newcomers = view.players.filter(
      (player) => player.id !== view.you && !player.isBot && !previous.includes(player.id),
    );
    seenPlayersRef.current = view.players.map((player) => player.id);
    if (previous.length === 0 || newcomers.length === 0) return;
    setJoinNotice(`${newcomers.map((player) => player.name).join("، ")} وارد میز شد`);
  }, [view]);

  async function copyInvite(): Promise<boolean> {
    if (!view?.roomCode) return false;
    const link = inviteLink(view.roomCode, telegramBot, telegramApp);
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
      setError("");
      return true;
    } catch {
      const input = document.querySelector<HTMLInputElement>("input.invite-link");
      if (input) {
        input.focus();
        input.select();
        try {
          if (document.execCommand("copy")) {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
            setError("");
            return true;
          }
        } catch {
          // Telegram WebView may block clipboard access.
        }
      }
      setError("کپی لینک انجام نشد؛ لینک را دستی بردارید");
      return false;
    }
  }

  function shareInvite() {
    if (!view?.roomCode) return;
    const link = inviteLink(view.roomCode, telegramBot, telegramApp);
    const text = `بیا اگزکت بازی کنیم. کد میز: ${view.roomCode}`;
    if (shareTelegramLink(link, text)) return;
    if (navigator.share) {
      void navigator.share({ title: "اگزکت", text, url: link }).catch(() => undefined);
      return;
    }
    void copyInvite();
  }

  function saveSettings() {
    send({ type: "updateSettings", playerCount: settingsCount, rounds: settingsRounds });
  }

  function updatePrefs(patch: Partial<PersonalPrefs>) {
    setPrefs((current) => ({ ...current, ...patch }));
  }

  async function leaveTable() {
    const message = view?.phase === "lobby"
      ? "از میز خارج می‌شوید؟"
      : "از بازی خارج می‌شوید؟ یک ربات جای شما بازی می‌کند.";
    if (!(await confirmAction(message))) return;
    send({ type: "leave" });
  }

  function saveDisplayName() {
    const next = displayName.trim();
    if (next.length < 2) {
      setError("نام باید حداقل ۲ حرف باشد");
      return;
    }
    send({ type: "rename", name: next });
  }

  function playCard(card: Card) {
    if (!view || playPending) return;
    const legal = view.legalCards.some((item) => item.suit === card.suit && item.rank === card.rank);
    const canPlay =
      view.phase === "playing" &&
      view.you === view.currentPlayerId &&
      !view.revealingTrick &&
      legal;
    if (!canPlay) {
      if (view.phase !== "playing") return;
      if (view.you !== view.currentPlayerId || view.revealingTrick) {
        setError("الان نوبت شما نیست");
        return;
      }
      const ledSuit = view.currentTrick[0]?.card.suit ?? null;
      if (ledSuit) setError(`باید ${SUIT_LABEL[ledSuit]} بازی کنید`);
      return;
    }
    const id = cardId(card);
    if (prefs.confirmPlay && selectedCard !== id) {
      setSelectedCard(id);
      setError("");
      return;
    }
    setSelectedCard(null);
    setPlayPending(true);
    send({ type: "play", card });
  }

  function send(payload: unknown) {
    setError("");
    socketRef.current?.send(JSON.stringify(payload));
  }

  function requireName(): boolean {
    if ((playerName || name).trim().length < 2) {
      setError("نام باید حداقل ۲ حرف باشد");
      return false;
    }
    return true;
  }

  function applyHomeName() {
    const next = name.trim();
    if (playerName && next !== playerName) send({ type: "rename", name: next });
  }

  function createTable(event: FormEvent) {
    event.preventDefault();
    if (!requireName()) return;
    if (playerName) {
      applyHomeName();
      send({ type: "create", playerCount, rounds, withBots: playWithBots });
      return;
    }
    pendingRef.current = { type: "create", playerCount, rounds, withBots: playWithBots };
    send({ type: "register", name });
  }

  function joinTable(event: FormEvent) {
    event.preventDefault();
    if (!requireName()) return;
    const code = invitedRoom && homeStep === "menu" ? invitedRoom : codeFromJoinInput(joinCode);
    if (!code) {
      setError("لینک یا کد میز را وارد کنید");
      return;
    }
    if (playerName) {
      applyHomeName();
      send({ type: "join", code });
      return;
    }
    pendingRef.current = { type: "join", code };
    send({ type: "register", name });
  }

  if (!connected || (telegramAuth && !playerName && !telegramAuthFailed)) {
    return (
      <main className="shell home-shell center">
        <p>در حال اتصال…</p>
      </main>
    );
  }

  if (!view) {
    const table = PLAYER_TABLE[playerCount];
    return (
      <main className="shell home-shell">
        <button
          type="button"
          className="icon-btn icon-only home-rules"
          aria-label={showRules ? "بستن قوانین" : "قوانین"}
          title={showRules ? "بستن قوانین" : "قوانین"}
          onClick={() => setShowRules((open) => !open)}
        >
          <Icon name="book" />
        </button>
        <section className="home-card">
          <img className="home-logo" src="/logo.webp" alt="EXACT" width={170} />
          <label>
            نام
            <input value={name} onChange={(event) => setName(event.target.value)} maxLength={24} />
          </label>
          {returnRoom && homeStep === "menu" ? (
            <button type="button" className="home-choice" onClick={() => send({ type: "join", code: returnRoom })}>
              <Icon name="link" />
              برگشت به بازی {returnRoom}
            </button>
          ) : null}
          {invitedRoom && homeStep === "menu" ? (
            <div className="stack">
              <form onSubmit={joinTable}>
                <button type="submit" className="home-choice">
                  <Icon name="link" />
                  پیوستن به میز
                </button>
              </form>
              <button type="button" className="home-choice home-choice-secondary" onClick={() => setHomeStep("create")}>
                <Icon name="plus" />
                ساخت میز
              </button>
            </div>
          ) : homeStep === "menu" ? (
            <div className="stack">
              <button type="button" className="home-choice" onClick={() => setHomeStep("create")}>
                <Icon name="plus" />
                ساخت میز
              </button>
              <button type="button" className="home-choice home-choice-secondary" onClick={() => setHomeStep("join")}>
                <Icon name="link" />
                پیوستن به لینک
              </button>
            </div>
          ) : homeStep === "create" ? (
            <form className="stack" onSubmit={createTable}>
              <label>
                تعداد بازیکن
                <select value={playerCount} onChange={(event) => setPlayerCount(Number(event.target.value))}>
                  {ALLOWED_PLAYER_COUNTS.map((count) => (
                    <option key={count} value={count}>
                      {fa(count)} نفره · {fa(PLAYER_TABLE[count].cardsEach)} برگ
                    </option>
                  ))}
                </select>
              </label>
              <label>
                تعداد دور
                <select value={rounds} onChange={(event) => setRounds(Number(event.target.value))}>
                  {[1, 2, 3, 4].map((count) => (
                    <option key={count} value={count}>
                      {fa(count)} دور
                    </option>
                  ))}
                </select>
              </label>
              <p className="hint">
                {fa(playerCount)} نفر، هر نفر {fa(table.cardsEach)} برگ
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={playWithBots}
                  onChange={(event) => setPlayWithBots(event.target.checked)}
                />
                بازی با ربات
              </label>
              <button type="submit" className="home-choice">
                <Icon name="plus" />
                ساخت میز
              </button>
              <button type="button" className="text-button" onClick={() => setHomeStep("menu")}>
                بازگشت
              </button>
            </form>
          ) : (
            <form className="stack" onSubmit={joinTable}>
              <label>
                لینک یا کد میز
                <input
                  className="code"
                  value={joinCode}
                  onChange={(event) => setJoinCode(event.target.value)}
                  placeholder="لینک یا کد"
                />
              </label>
              <button type="submit" className="home-choice">
                <Icon name="link" />
                پیوستن
              </button>
              <button type="button" className="text-button" onClick={() => setHomeStep("menu")}>
                بازگشت
              </button>
            </form>
          )}
          {error && <p className="error">{error}</p>}
        </section>
        {showRules && <Rules onClose={() => setShowRules(false)} />}
      </main>
    );
  }

  const you = view.players.find((player) => player.id === view.you);
  const current = view.players.find((player) => player.id === view.currentPlayerId);
  const ledSuit = view.currentTrick[0]?.card.suit ?? null;
  const rulerName = view.players.find((player) => player.id === view.rulerId)?.name ?? "—";
  const nextRulerId =
    view.dealNumber < view.totalDeals ? view.queue[view.dealNumber % view.playerCount] : null;
  const nextRulerName = view.players.find((player) => player.id === nextRulerId)?.name ?? null;
  const hand = sortHand(view.hand, prefs.handSort === "trump" ? view.trump : null);
  const trickReveal = Boolean(view.revealingTrick && view.lastTrick);
  const waitingLead = Boolean(
    view.phase === "playing" &&
      !view.revealingTrick &&
      view.lastTrick &&
      view.currentTrick.length === 0 &&
      view.currentPlayerId,
  );
  const shownPlays = trickReveal ? (view.lastTrick?.plays ?? []) : view.currentTrick;
  const showDealScores = (view.phase === "dealEnd" || view.phase === "gameOver") && !view.revealingTrick;
  const turnOpen =
    !view.revealingTrick &&
    Boolean(view.currentPlayerId) &&
    (view.phase === "playing" || view.phase === "bidding" || view.phase === "trump");
  const yourTurnNow = turnOpen && view.currentPlayerId === view.you;
  const turnNotice = !turnOpen
    ? ""
    : yourTurnNow
      ? "نوبت شماست"
      : current
        ? `نوبت ${current.name}`
        : "";
  const awayPlayers = view.players.filter((player) => player.substituted);
  const awayNotice = awayPlayers
    .map((player) => `${player.name} قطع شد؛ جایش ربات بازی می‌کند`)
    .join(" · ");

  return (
    <main
      className={
        view.phase === "lobby"
          ? "shell lobby-shell"
          : `shell table-shell cards-${prefs.cardSize} hand-${prefs.handLayout} players-${view.playerCount}`
      }
    >
      {view.phase === "lobby" ? (
        <header className="lobby-top">
          <div className="lobby-user">
            <span className="lobby-avatar">
              <Icon name="user" />
              {view.you === view.hostId ? (
                <span className="lobby-crown">
                  <Icon name="crown" />
                </span>
              ) : null}
            </span>
            <span>{you?.name}</span>
          </div>
          <div className="lobby-tools">
            <button
              type="button"
              className="lobby-tool"
              aria-label={showSettings ? "بستن تنظیمات" : "تنظیمات"}
              onClick={() => {
                setShowSettings((open) => !open);
                setShowRules(false);
              }}
            >
              <span className="lobby-tool-icon">
                <Icon name="gear" />
              </span>
              تنظیمات
            </button>
            <button
              type="button"
              className="lobby-tool"
              aria-label="قوانین"
              onClick={() => {
                setShowRules((open) => !open);
                setShowSettings(false);
              }}
            >
              <span className="lobby-tool-icon">
                <Icon name="book" />
              </span>
              قوانین
            </button>
            <button
              type="button"
              className="lobby-tool"
              aria-label="خروج"
              onClick={() => void leaveTable()}
            >
              <span className="lobby-tool-icon">
                <Icon name="close" />
              </span>
              خروج
            </button>
          </div>
        </header>
      ) : (
      <header className="table-top">
        <img className="table-logo" src="/logo.webp" alt="EXACT" />
        <div className="table-tools">
          <span className="table-count">
            <Icon name="users" />
            {fa(view.dealNumber)}/{fa(view.totalDeals)}
          </span>
          <button
            type="button"
            className="table-tool"
            aria-label="قوانین"
            title="قوانین"
            onClick={() => {
              setShowRules((open) => !open);
              setShowSettings(false);
            }}
          >
            <Icon name="book" />
          </button>
          <button
            type="button"
            className="table-tool"
            aria-label={showSettings ? "بستن تنظیمات" : "تنظیمات"}
            title={showSettings ? "بستن تنظیمات" : "تنظیمات"}
            onClick={() => {
              setShowSettings((open) => !open);
              setShowRules(false);
            }}
          >
            <Icon name="gear" />
          </button>
          <button
            type="button"
            className="table-tool"
            aria-label="خروج از بازی"
            title="خروج از بازی"
            onClick={() => void leaveTable()}
          >
            <Icon name="close" />
          </button>
        </div>
      </header>
      )}

      {error && <p className="error banner">{error}</p>}

      {showRules && <Rules onClose={() => setShowRules(false)} />}

      {showSettings && (
        <section className="panel settings">
          <div className="settings-head">
            <button
              type="button"
              className="settings-close"
              aria-label="بستن تنظیمات"
              onClick={() => setShowSettings(false)}
            >
              بستن
            </button>
          </div>
          <div className="settings-body">
          {view.you === view.hostId ? (
            <div className="settings-tabs">
              <button
                type="button"
                className={settingsTab === "table" ? "active" : ""}
                onClick={() => setSettingsTab("table")}
              >
                تنظیمات میز
              </button>
              <button
                type="button"
                className={settingsTab === "personal" ? "active" : ""}
                onClick={() => setSettingsTab("personal")}
              >
                تنظیمات شخصی
              </button>
            </div>
          ) : (
            <h2>تنظیمات</h2>
          )}
          {(view.you === view.hostId || view.phase === "gameOver") && (
            <button type="button" className="danger" onClick={() => send({ type: "closeTable" })}>
              بستن کامل بازی
            </button>
          )}
          {(view.you !== view.hostId || settingsTab === "personal") && (
            <>
          {telegramUsername ? <p className="hint">@{telegramUsername}</p> : null}
          <label>
            نام نمایشی
            <input value={displayName} onChange={(event) => setDisplayName(event.target.value)} maxLength={24} />
          </label>
          <button type="button" onClick={saveDisplayName}>
            ذخیره نام
          </button>
          <label>
            اندازه کارت
            <select
              value={prefs.cardSize}
              onChange={(event) => updatePrefs({ cardSize: event.target.value as PersonalPrefs["cardSize"] })}
            >
              <option value="small">کوچک</option>
              <option value="medium">معمولی</option>
              <option value="large">بزرگ</option>
            </select>
          </label>
          <label>
            مرتب‌سازی دست
            <select
              value={prefs.handSort}
              onChange={(event) => updatePrefs({ handSort: event.target.value as PersonalPrefs["handSort"] })}
            >
              <option value="suit">بر اساس خال</option>
              <option value="trump">اول حکم</option>
            </select>
          </label>
          <label>
            چینش دست
            <select
              value={prefs.handLayout}
              onChange={(event) => updatePrefs({ handLayout: event.target.value as PersonalPrefs["handLayout"] })}
            >
              <option value="fan">بادبزن</option>
              <option value="row">باز</option>
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={prefs.sound}
              onChange={(event) => {
                updatePrefs({ sound: event.target.checked });
                if (event.target.checked) playTurnSound();
              }}
            />
            صدا
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={prefs.vibrate}
              onChange={(event) => updatePrefs({ vibrate: event.target.checked })}
            />
            لرزش وقتی نوبت شماست
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={prefs.confirmPlay}
              onChange={(event) => updatePrefs({ confirmPlay: event.target.checked })}
            />
            تأیید قبل از بازی کارت
          </label>
            </>
          )}

          {view.you === view.hostId && settingsTab === "table" && (
            <>
          <label>
            تعداد بازیکن
            <select
              value={settingsCount}
              disabled={view.phase !== "lobby"}
              onChange={(event) => setSettingsCount(Number(event.target.value))}
            >
              {ALLOWED_PLAYER_COUNTS.map((count) => (
                <option key={count} value={count}>
                  {fa(count)} نفره · {fa(PLAYER_TABLE[count].cardsEach)} برگ
                </option>
              ))}
            </select>
          </label>
          <label>
            تعداد دور
            <select
              value={settingsRounds}
              disabled={view.phase !== "lobby"}
              onChange={(event) => setSettingsRounds(Number(event.target.value))}
            >
              {[1, 2, 3, 4].map((count) => (
                <option key={count} value={count}>
                  {fa(count)} دور
                </option>
              ))}
            </select>
          </label>
          {view.phase === "lobby" ? (
            <button type="button" onClick={saveSettings}>
              ذخیره تنظیمات
            </button>
          ) : (
            <p className="hint">برای کم یا زیاد کردن بازیکن‌ها، اول بازی را به صفحه انتظار برگردانید.</p>
          )}
          {view.phase !== "lobby" && (
            <button type="button" onClick={() => send({ type: "resetGame" })}>
              بازی را ریست کن
            </button>
          )}
            </>
          )}
          </div>
        </section>
      )}

      {view.phase === "lobby" && (
        <section className="lobby-board">
          <img className="lobby-logo" src="/logo.webp" alt="EXACT" width={170} />
          {joinNotice && <p className="join-notice">{joinNotice}</p>}
          {!view.botsOnly && (
            <div className="lobby-invite">
              <strong className="lobby-code">{view.roomCode}</strong>
              <div className="lobby-invite-actions">
                <button type="button" className="lobby-invite-btn" onClick={() => void copyInvite()}>
                  <Icon name={copied ? "check" : "link"} />
                  {copied ? "کپی شد" : "کپی لینک میز"}
                </button>
                <button type="button" className="lobby-invite-btn" onClick={shareInvite}>
                  <Icon name="send" />
                  ارسال دعوتنامه با تلگرام
                </button>
              </div>
            </div>
          )}
          <ul className="lobby-members">
            <li className="lobby-members-count">
              {fa(view.players.length)} از {fa(view.playerCount)} نفر
            </li>
            {view.players.map((player) => (
              <li key={player.id}>
                {player.name}
                {player.id === view.hostId ? " · میزبان" : ""}
                {player.isBot ? " · ربات" : ""}
              </li>
            ))}
          </ul>
          {view.you === view.hostId && view.players.length < view.playerCount ? (
            <div className="lobby-short">
              <p>
                {view.canStart
                  ? `شروع بازی با تعداد ${fa(view.players.length)} نفر، یا بقیه اعضا با ربات پر میشود.`
                  : "بقیه اعضا با ربات پر میشود، یا منتظر بازیکن بمانید."}
              </p>
              {view.canStart ? (
                <button type="button" className="lobby-start" onClick={() => send({ type: "start" })}>
                  <Icon name="play" />
                  شروع بازی با تعداد {fa(view.players.length)} نفر
                </button>
              ) : null}
              <button type="button" className="lobby-fill" onClick={() => send({ type: "fillBots" })}>
                بقیه اعضا با ربات پر میشود
              </button>
            </div>
          ) : view.you === view.hostId ? (
            <button
              type="button"
              className="lobby-start"
              aria-label="شروع بازی"
              disabled={!view.canStart}
              onClick={() => send({ type: "start" })}
            >
              <Icon name="play" />
              شروع بازی
            </button>
          ) : (
            <p className="lobby-wait">منتظر شروع میزبان</p>
          )}
        </section>
      )}

      {view.phase !== "lobby" && (
        <>
          <section className="table-status">
            <div className="trump-mark" aria-label={view.trump ? `حکم ${SUIT_LABEL[view.trump]}` : "حکم"}>
              <small>حکم</small>
              <span className={`table-status-icon trump-icon ${view.trump && isRed(view.trump) ? "red" : "black"}`}>
                {view.trump ? SUIT_SYMBOL[view.trump] : "—"}
              </span>
            </div>
            <div className="ruler-mark">
              <Icon name="crown" />
              <b>حاکم {rulerName}</b>
            </div>
            <div className="turn-mark">
              <Icon name="clock" />
              <small>نوبت</small>
              <b>{current?.name ?? "—"}</b>
            </div>
          </section>
          {awayNotice ? (
            <p className="away-notice" role="status">
              {awayNotice}
            </p>
          ) : null}
          {showDealScores && view.lastDealScores && (
            <section className="panel">
              <h2>{view.phase === "gameOver" ? "پایان بازی" : "امتیاز این نوبت پخش"}</h2>
              <table className="score-table">
                <thead>
                  <tr>
                    <th>نام</th>
                    <th>اعلام</th>
                    <th>گرفته</th>
                    <th>این نوبت</th>
                    <th>کل</th>
                  </tr>
                </thead>
                <tbody>
                  {[...view.lastDealScores]
                    .sort((a, b) => {
                      const scoreA = view.players.find((item) => item.id === a.playerId)?.score ?? 0;
                      const scoreB = view.players.find((item) => item.id === b.playerId)?.score ?? 0;
                      return scoreB - scoreA || b.points - a.points;
                    })
                    .map((row) => {
                    const player = view.players.find((item) => item.id === row.playerId);
                    return (
                      <tr key={row.playerId} className={row.playerId === view.you ? "you" : ""}>
                        <td>{player?.name}</td>
                        <td>{fa(row.bid)}</td>
                        <td>{fa(row.taken)}</td>
                        <td>{fa(row.points)}</td>
                        <td>{fa(player?.score ?? 0)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {view.phase === "gameOver" && (
                <p>
                  برنده:{" "}
                  {view.winnerIds
                    .map((id) => view.players.find((player) => player.id === id)?.name)
                    .join("، ")}
                </p>
              )}
              {view.phase === "dealEnd" && nextRulerName && (
                <p>حاکم نوبت پخش بعد: {nextRulerName}</p>
              )}
              {view.phase === "dealEnd" && view.you === view.hostId && (
                <button type="button" onClick={() => send({ type: "nextDeal" })}>
                  نوبت پخش بعد
                </button>
              )}
              {view.phase === "gameOver" && view.you === view.hostId && (
                <button type="button" onClick={() => send({ type: "resetGame" })}>
                  بازی جدید با همین میز
                </button>
              )}
              {view.phase === "gameOver" && (
                <button type="button" className="danger" onClick={() => send({ type: "closeTable" })}>
                  بستن کامل بازی
                </button>
              )}
            </section>
          )}

          {(view.phase === "playing" || view.phase === "trump" || view.phase === "bidding" || view.revealingTrick) && (
            <section className="players" aria-label="وضع بازیکن‌ها" ref={playersStripRef}>
              {view.players.map((player) => {
                const classes = [
                  "seat",
                  player.id === view.rulerId ? "ruler" : "",
                  player.id === view.currentPlayerId && turnOpen ? "active" : "",
                  player.substituted ? "away" : "",
                ]
                  .filter(Boolean)
                  .join(" ");
                return (
                  <span key={player.id} className={classes}>
                    {player.id === view.rulerId ? <Icon name="crown" /> : null}
                    <b>{player.name}</b>
                    {player.substituted ? <small>ربات</small> : null}
                    {player.bid !== null && (
                      <span>
                        {fa(player.taken)}/{fa(player.bid)}
                      </span>
                    )}
                  </span>
                );
              })}
            </section>
          )}

          {(view.phase === "playing" || view.revealingTrick) && (
          <section className="trick">
            {view.removedTwoSuits.length > 0 && (
              <p
                className="trick-removed"
                aria-label={`در دست کسی نیست: ${view.removedTwoSuits.map((suit) => `۲ ${SUIT_LABEL[suit]}`).join("، ")}`}
              >
                {view.removedTwoSuits.map((suit) => (
                  <span key={suit} className={isRed(suit) ? "red" : "black"}>
                    ۲{SUIT_SYMBOL[suit]}
                  </span>
                ))}
              </p>
            )}
            {ledSuit && !trickReveal && !waitingLead ? (
              <span
                className={`led-suit ${isRed(ledSuit) ? "red" : "black"}`}
                aria-label={SUIT_LABEL[ledSuit]}
              >
                {SUIT_SYMBOL[ledSuit]}
              </span>
            ) : null}
            {shownPlays.map((play) => (
              <div key={`${play.playerId}-${cardId(play.card)}`} className="played">
                <small>{view.players.find((player) => player.id === play.playerId)?.name}</small>
                <CardFace card={play.card} />
              </div>
            ))}
          </section>
          )}

          {view.phase === "trump" && view.you === view.rulerId && (
            <section className="panel play-panel trump-panel">
              <h2>حکم را انتخاب کنید</h2>
              <div className="suit-row">
                {SUITS.map((suit) => (
                  <button
                    key={suit}
                    type="button"
                    className={`suit-btn ${isRed(suit) ? "red" : "black"}`}
                    aria-label={SUIT_LABEL[suit]}
                    title={SUIT_LABEL[suit]}
                    onClick={() => send({ type: "trump", suit })}
                  >
                    <b>{SUIT_SYMBOL[suit]}</b>
                  </button>
                ))}
              </div>
            </section>
          )}

          {view.phase === "trump" && view.you !== view.rulerId && (
            <section className="panel play-panel">
              <h2>حاکم {rulerName} است</h2>
            </section>
          )}

          {view.phase === "bidding" && view.you === view.currentPlayerId && (
            <section className="panel play-panel">
              {view.trump && (
                <p className="bid-trump" aria-label={`حکم ${SUIT_LABEL[view.trump]}`}>
                  حکم <span className={isRed(view.trump) ? "red" : "black"}>{SUIT_SYMBOL[view.trump]}</span>
                </p>
              )}
              <h2>چند دست می‌گیرید؟</h2>
              <p className="bid-alert" role="alert">
                باید دقیقاً همین تعداد دستی که انتخاب می‌کنید را بگیرید؛ نه کمتر و نه بیشتر.
              </p>
              {view.forbiddenBid !== null && (
                <p className="bid-forbidden">
                  <button
                    type="button"
                    className="bid-help"
                    aria-label={`توضیح عدد ممنوع ${fa(view.forbiddenBid)}`}
                    title="توضیح"
                    aria-expanded={showForbiddenHelp}
                    onClick={() => setShowForbiddenHelp((open) => !open)}
                  >
                    i
                  </button>
                  <span>عدد ممنوع: {fa(view.forbiddenBid)}</span>
                </p>
              )}
              <div className="bid-grid">
                {Array.from({ length: view.cardsEach + 1 }, (_, value) => (
                  <button
                    key={value}
                    type="button"
                    disabled={view.forbiddenBid === value}
                    onClick={() => send({ type: "bid", value })}
                  >
                    {fa(value)}
                  </button>
                ))}
              </div>
              {showForbiddenHelp && view.forbiddenBid !== null && (
                <p className="bid-help-text" role="note">
                  شما نفر آخر هستید و نمی‌توانید عدد {fa(view.forbiddenBid)} را انتخاب کنید، چون با آن جمع
                  اعلام همه برابر تعداد دست‌ها می‌شود. اگر عدد دیگری را بگیرید و دقیقاً همان را ببرید، ۱۵
                  امتیاز به شما اضافه می‌شود.
                </p>
              )}
            </section>
          )}

          {view.phase === "bidding" && view.you !== view.currentPlayerId && current && (
            <section className="panel play-panel">
              {view.trump && (
                <p className="bid-trump" aria-label={`حکم ${SUIT_LABEL[view.trump]}`}>
                  حکم <span className={isRed(view.trump) ? "red" : "black"}>{SUIT_SYMBOL[view.trump]}</span>
                </p>
              )}
              <h2>نوبت اعلام {current.name}</h2>
            </section>
          )}

          {turnNotice ? (
            <p className="turn-notice" role="status">
              {turnNotice}
            </p>
          ) : null}

          {(view.phase === "playing" || view.phase === "trump" || view.phase === "bidding") && (
          <section className="hand" style={{ "--hand-n": hand.length } as CSSProperties}>
            {hand.map((card, index) => {
              const legal = view.legalCards.some((item) => item.suit === card.suit && item.rank === card.rank);
              const yourTurn =
                view.phase === "playing" &&
                view.you === view.currentPlayerId &&
                !view.revealingTrick &&
                !playPending;
              const blocked = yourTurn && !legal;
              const frozen = !yourTurn || !legal;
              const playable = yourTurn && legal && view.legalCards.length < hand.length;
              const selected = yourTurn && selectedCard === cardId(card);
              return (
                <button
                  key={cardId(card)}
                  type="button"
                  className={[
                    "card-btn",
                    selected ? "selected" : "",
                    blocked ? "blocked" : "",
                    frozen ? "frozen" : "",
                    playable ? "playable" : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  disabled={frozen}
                  onMouseDown={(event) => event.preventDefault()}
                  style={
                    prefs.handLayout === "fan"
                      ? ({
                          "--fan-i": index,
                          "--fan-rotate": `${fanRotate(index, hand.length)}deg`,
                        } as CSSProperties)
                      : undefined
                  }
                  onClick={() => playCard(card)}
                >
                  <CardFace card={card} dim={blocked} />
                </button>
              );
            })}
          </section>
          )}
        </>
      )}

      <section className={chatOpen ? "chat chat-open" : "chat"}>
        {chatOpen && (
          <div className="chat-popup">
            <div className="chat-bar">
              <b>چت</b>
              <button
                type="button"
                className="chat-expand"
                aria-label="کوچک کردن چت"
                title="کوچک کردن چت"
                onClick={() => setChatOpen(false)}
              >
                <Icon name="close" />
              </button>
            </div>
            <div className="chat-log" ref={chatLogRef}>
              {view.chat.length === 0 ? <p className="chat-empty">هنوز پیامی نیست</p> : null}
              {view.chat.map((message) => (
                <p key={message.id}>
                  <strong>{message.name}: </strong>
                  {message.text}
                </p>
              ))}
              <div ref={chatEndRef} />
            </div>
          </div>
        )}
        <form
          className="chat-compose"
          onSubmit={(event) => {
            event.preventDefault();
            send({ type: "chat", text: chatText });
            setChatText("");
            setChatOpen(true);
          }}
        >
          <button type="submit" className="icon-btn icon-only" aria-label="ارسال" title="ارسال">
            <Icon name="send" />
          </button>
          <input
            value={chatText}
            onChange={(event) => setChatText(event.target.value)}
            maxLength={200}
          />
          <button
            type="button"
            className="chat-expand"
            aria-label={chatOpen ? "کوچک کردن چت" : "باز کردن چت"}
            title={chatOpen ? "کوچک کردن چت" : "باز کردن چت"}
            onClick={() => setChatOpen((open) => !open)}
          >
            <Icon name={chatOpen ? "close" : "chat"} />
            {!chatOpen && view.chat.length > seenChatCount ? (
              <span className="chat-badge">{fa(view.chat.length - seenChatCount)}</span>
            ) : null}
          </button>
        </form>
      </section>
    </main>
  );
}

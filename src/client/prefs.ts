export type CardSize = "small" | "medium" | "large";
export type HandSort = "suit" | "trump";
export type HandLayout = "fan" | "row";

export type PersonalPrefs = {
  sound: boolean;
  vibrate: boolean;
  confirmPlay: boolean;
  cardSize: CardSize;
  handSort: HandSort;
  handLayout: HandLayout;
};

const PREFS_KEY = "exact.prefs";
const PREFS_VERSION = 2;

export const DEFAULT_PREFS: PersonalPrefs = {
  sound: true,
  vibrate: true,
  confirmPlay: false,
  cardSize: "medium",
  handSort: "suit",
  handLayout: "fan",
};

export function loadPrefs(): PersonalPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<PersonalPrefs> & { prefsVersion?: number };
    const migrated = parsed.prefsVersion !== PREFS_VERSION;
    return {
      sound: migrated ? true : parsed.sound !== false,
      vibrate: migrated ? true : parsed.vibrate !== false,
      confirmPlay: Boolean(parsed.confirmPlay),
      cardSize: parsed.cardSize === "small" || parsed.cardSize === "large" ? parsed.cardSize : "medium",
      handSort: parsed.handSort === "trump" ? "trump" : "suit",
      handLayout: parsed.handLayout === "row" ? "row" : "fan",
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function savePrefs(prefs: PersonalPrefs) {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, prefsVersion: PREFS_VERSION }));
}

let audioContext: AudioContext | null = null;

function getAudio(): AudioContext | null {
  const Ctor = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioContext) audioContext = new Ctor();
  return audioContext;
}

export function playTurnSound() {
  const audio = getAudio();
  if (!audio) return;
  void audio.resume();
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = "sine";
  oscillator.frequency.value = 740;
  gain.gain.value = 0.05;
  oscillator.connect(gain);
  gain.connect(audio.destination);
  oscillator.start();
  oscillator.stop(audio.currentTime + 0.12);
}

export function vibrateTurn() {
  const haptic = window.Telegram?.WebApp?.HapticFeedback;
  if (haptic?.impactOccurred) {
    haptic.impactOccurred("medium");
    return;
  }
  navigator.vibrate?.(40);
}

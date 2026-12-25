import { isRed, rankLabel, SUIT_SYMBOL } from "../shared/cards";
import type { Card, Rank } from "../shared/types";

type Pip = { x: number; y: number; invert?: boolean };

const PIPS: Record<number, Pip[]> = {
  2: [
    { x: 50, y: 24 },
    { x: 50, y: 76, invert: true },
  ],
  3: [
    { x: 50, y: 24 },
    { x: 50, y: 50 },
    { x: 50, y: 76, invert: true },
  ],
  4: [
    { x: 32, y: 24 },
    { x: 68, y: 24 },
    { x: 32, y: 76, invert: true },
    { x: 68, y: 76, invert: true },
  ],
  5: [
    { x: 32, y: 24 },
    { x: 68, y: 24 },
    { x: 50, y: 50 },
    { x: 32, y: 76, invert: true },
    { x: 68, y: 76, invert: true },
  ],
  6: [
    { x: 32, y: 24 },
    { x: 68, y: 24 },
    { x: 32, y: 50 },
    { x: 68, y: 50 },
    { x: 32, y: 76, invert: true },
    { x: 68, y: 76, invert: true },
  ],
  7: [
    { x: 32, y: 22 },
    { x: 68, y: 22 },
    { x: 50, y: 36 },
    { x: 32, y: 50 },
    { x: 68, y: 50 },
    { x: 32, y: 78, invert: true },
    { x: 68, y: 78, invert: true },
  ],
  8: [
    { x: 32, y: 22 },
    { x: 68, y: 22 },
    { x: 50, y: 36 },
    { x: 32, y: 50 },
    { x: 68, y: 50 },
    { x: 50, y: 64, invert: true },
    { x: 32, y: 78, invert: true },
    { x: 68, y: 78, invert: true },
  ],
  9: [
    { x: 32, y: 20 },
    { x: 68, y: 20 },
    { x: 32, y: 38 },
    { x: 68, y: 38 },
    { x: 50, y: 50 },
    { x: 32, y: 62, invert: true },
    { x: 68, y: 62, invert: true },
    { x: 32, y: 80, invert: true },
    { x: 68, y: 80, invert: true },
  ],
  10: [
    { x: 32, y: 18 },
    { x: 68, y: 18 },
    { x: 50, y: 30 },
    { x: 32, y: 40 },
    { x: 68, y: 40 },
    { x: 32, y: 60, invert: true },
    { x: 68, y: 60, invert: true },
    { x: 50, y: 70, invert: true },
    { x: 32, y: 82, invert: true },
    { x: 68, y: 82, invert: true },
  ],
};

function faceFile(rank: Rank): string | null {
  if (rank === 11) return "jack";
  if (rank === 12) return "queen";
  if (rank === 13) return "king";
  return null;
}

export function CardFace({ card, dim = false }: { card: Card; dim?: boolean }) {
  const symbol = SUIT_SYMBOL[card.suit];
  const label = rankLabel(card.rank);
  const color = isRed(card.suit) ? "red" : "black";
  const face = faceFile(card.rank);

  return (
    <span
      className={`card ${color} ${dim ? "dim" : ""} ${card.rank >= 9 && card.rank <= 10 ? "tight" : ""}`}
      aria-label={`${label} ${symbol}`}
    >
      {face ? (
        <img
          className="card-image"
          src={`/cards/${face}-${card.suit}.webp`}
          alt=""
          width={276}
          height={390}
          decoding="async"
        />
      ) : (
        <>
          <span className="card-corner top">
            <b>{label}</b>
            <i>{symbol}</i>
          </span>

          {card.rank === 14 && <span className="card-ace">{symbol}</span>}

          {card.rank >= 2 && card.rank <= 10 && (
            <span className="card-pips">
              {PIPS[card.rank].map((pip, index) => (
                <i
                  key={index}
                  className={pip.invert ? "pip invert" : "pip"}
                  style={{ left: `${pip.x}%`, top: `${pip.y}%` }}
                >
                  {symbol}
                </i>
              ))}
            </span>
          )}

          <span className="card-corner bottom">
            <b>{label}</b>
            <i>{symbol}</i>
          </span>
        </>
      )}
    </span>
  );
}

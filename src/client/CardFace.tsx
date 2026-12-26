import { isRed, rankLabel, SUIT_SYMBOL } from "../shared/cards";
import type { Card, Rank } from "../shared/types";

function cardFile(rank: Rank): string {
  if (rank === 11) return "jack";
  if (rank === 12) return "queen";
  if (rank === 13) return "king";
  if (rank === 14) return "ace";
  return String(rank);
}

export function CardFace({ card, dim = false }: { card: Card; dim?: boolean }) {
  const symbol = SUIT_SYMBOL[card.suit];
  const label = rankLabel(card.rank);
  const tone = isRed(card.suit) ? "red" : "black";

  return (
    <span className={`card ${tone} ${dim ? "dim" : ""}`} aria-label={`${label} ${symbol}`}>
      <img
        className="card-image"
        src={`/cards/v6/${cardFile(card.rank)}-${card.suit}.webp`}
        alt=""
        width={160}
        height={224}
        decoding="async"
        draggable={false}
      />
    </span>
  );
}

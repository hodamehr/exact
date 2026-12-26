import { rankLabel, SUIT_SYMBOL } from "../shared/cards";
import type { Card, Rank } from "../shared/types";

function cardFile(rank: Rank): string {
  if (rank === 11) return "jack";
  if (rank === 12) return "queen";
  if (rank === 13) return "king";
  if (rank === 14) return "ace";
  return String(rank);
}

export function CardFace({
  card,
  dim = false,
  tone = "light",
}: {
  card: Card;
  dim?: boolean;
  tone?: "light" | "dark";
}) {
  const symbol = SUIT_SYMBOL[card.suit];
  const label = rankLabel(card.rank);
  const suffix = tone === "dark" ? "-dark" : "";

  return (
    <span className={`card ${dim ? "dim" : ""} ${tone}`} aria-label={`${label} ${symbol}`}>
      <img
        className="card-image"
        src={`/cards/v2/${cardFile(card.rank)}-${card.suit}${suffix}.webp`}
        alt=""
        width={276}
        height={390}
        decoding="async"
      />
    </span>
  );
}

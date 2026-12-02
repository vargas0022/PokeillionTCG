import { APP_NAME, APP_SUBTITLE, APP_TAGLINE } from "@/config/app";
import { BadgeMark, badgeName } from "@/components/Badge";
import { Disclaimer } from "@/components/Disclaimer";
import type { TodayResponse } from "@/lib/types";

function formatDate(date: string): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(Date.parse(`${date}T00:00:00.000Z`));
}

export function TitleScreen({
  today,
  onPlay,
  onHow,
}: {
  today: TodayResponse;
  onPlay: () => void;
  onHow: () => void;
}) {
  const worn = badgeName(today.badge.worn);
  return (
    <section className="pk-binder" aria-labelledby="pk-title">
      <p className="pk-kicker">
        Day {today.day} · {formatDate(today.date)}
      </p>
      <h1 id="pk-title" className="pk-logo">
        {APP_NAME}
      </h1>
      <p className="pk-tagline">{APP_TAGLINE}</p>
      <p className="pk-subtitle">{APP_SUBTITLE}</p>
      <p className="pk-meta">
        {today.label} · {today.players === 1 ? "1 trainer today" : `${today.players.toLocaleString("en-US")} trainers today`}
      </p>
      <p className="pk-streak">
        <BadgeMark id={today.badge.worn} />
        <span>
          Streak {today.streak.streak}
          {worn ? ` · ${worn}` : ""} · Best {today.streak.best}
        </span>
      </p>
      <button type="button" className="pk-btn pk-btn-primary" onClick={onPlay}>
        Play
      </button>
      <button type="button" className="pk-btn" onClick={onHow}>
        How to play
      </button>
      <Disclaimer compact />
    </section>
  );
}

"use client";

import { useEffect } from "react";
import { HowTo } from "@/components/HowTo";
import { Hud } from "@/components/Hud";
import { Results } from "@/components/Results";
import { Reveal } from "@/components/Reveal";
import { TitleScreen } from "@/components/TitleScreen";
import { useGame } from "@/hooks/use-game";

export function Game() {
  const game = useGame();

  useEffect(() => {
    if (game.phase !== "play") return;
    if (!window.matchMedia("(min-width: 768px)").matches) return;
    game.inputRef.current?.focus();
  }, [game.phase, game.play?.idx, game.play?.suggestion, game.inputRef]);

  if (game.phase === "loading") {
    return (
      <section className="pk-binder" aria-live="polite">
        <p className="pk-meta">Shuffling today&apos;s pack...</p>
      </section>
    );
  }

  if (game.phase === "error" || !game.today) {
    return (
      <section className="pk-binder" role="alert">
        <h1 className="pk-logo pk-logo-small">Hold on</h1>
        <p>{game.error ?? "The table is quiet. Check your connection and try again."}</p>
        <button type="button" className="pk-btn pk-btn-primary" onClick={() => void game.boot()}>
          Retry
        </button>
      </section>
    );
  }

  if (game.phase === "how") {
    return <HowTo onBack={() => game.setPhase(game.summary ? "results" : "title")} />;
  }

  if (game.phase === "play" && game.play) {
    return (
      <Hud
        play={game.play}
        results={game.results}
        inputRef={game.inputRef}
        onSubmit={(answer) => void game.submit(answer, false)}
        onConfirm={(entityId, name) => void game.submit(name, true, entityId)}
        onDismiss={() => {
          game.dismiss();
          game.inputRef.current?.focus();
        }}
        onExpire={game.expire}
      />
    );
  }

  if (game.phase === "reveal" && game.reveal) {
    return <Reveal reveal={game.reveal} onNext={() => void game.advance()} />;
  }

  if (game.phase === "results" && game.summary) {
    return <Results summary={game.summary} breakdown={game.breakdown} onHow={() => game.setPhase("how")} />;
  }

  return <TitleScreen today={game.today} onPlay={() => void game.playToday()} onHow={() => game.setPhase("how")} />;
}

import { APP_NAME, MASTER_SET_GOAL, PRIOR_NOTE, THEORETICAL_MAX } from "@/config/app";
import { TIER_GLYPH, TIER_LABEL, TIER_POINTS, type Tier } from "@/contract";
import { MILESTONES } from "@/engine/milestones";
import { BADGE_LADDER } from "@/engine/streaks";
import { Disclaimer } from "@/components/Disclaimer";

const SHOWN: Tier[] = ["miss", "common", "uncommon", "rare", "rr", "ir", "sir", "pull"];

export function HowTo({ onBack }: { onBack: () => void }) {
  return (
    <section className="pk-binder" aria-labelledby="pk-how-title">
      <h1 id="pk-how-title" className="pk-logo pk-logo-small">
        How to play
      </h1>
      <ul className="pk-list">
        <li>Everyone plays the same 7 prompts each UTC day.</li>
        <li>You have 20 seconds for each prompt. The clock lives on the server.</li>
        <li>
          A valid answer adds cards to your Master Set. Common guesses add fewer cards. The single rarest valid
          answer is a One in a Pull and adds 30. If several answers tie for rarest, nobody gets 30.
        </li>
        <li>
          The Master Set goal is {MASTER_SET_GOAL} cards. A perfect day is {THEORETICAL_MAX}.
        </li>
        <li>{PRIOR_NOTE}</li>
        <li>
          Finish all 7 prompts to keep your streak. A timeout still counts as a finish. Leaving mid-run does not.
          Miss a day and the current streak resets. Your best streak and badges stay.
        </li>
        <li>
          Your trainer id is saved in this browser only. If you clear site data, you start as a new trainer. That is
          expected for this version of {APP_NAME}.
        </li>
      </ul>
      <h2>Card values</h2>
      <ul className="pk-tier-table">
        {SHOWN.map((tier) => (
          <li key={tier}>
            <span aria-hidden="true">{TIER_GLYPH[tier]}</span>
            <span>{TIER_LABEL[tier]}</span>
            <span>
              {TIER_POINTS[tier].min === TIER_POINTS[tier].max
                ? TIER_POINTS[tier].min
                : `${TIER_POINTS[tier].min}-${TIER_POINTS[tier].max}`}
            </span>
          </li>
        ))}
      </ul>
      <h2>Master Set</h2>
      <ul className="pk-list">
        {MILESTONES.map((milestone) => (
          <li key={milestone.name}>
            {milestone.cards} · {milestone.name}
          </li>
        ))}
      </ul>
      <h2>Streak badges</h2>
      <ul className="pk-list">
        {BADGE_LADDER.map((badge) => (
          <li key={badge.id}>
            {badge.name} · {badge.days} days
          </li>
        ))}
      </ul>
      <Disclaimer compact />
      <button type="button" className="pk-btn" onClick={onBack}>
        Back
      </button>
    </section>
  );
}

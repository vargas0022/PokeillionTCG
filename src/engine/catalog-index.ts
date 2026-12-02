import type { CatalogSnapshot } from "@/engine/catalog";
import type { NamedEntity } from "@/engine/match";

export function namedFromSnapshot(snapshot: CatalogSnapshot, aliases: Record<string, string[]>): NamedEntity[] {
  const rows: NamedEntity[] = [];
  const push = (id: string, name: string, kind: string) => {
    rows.push({ id, name, kind, aliases: aliases[id] ?? [] });
  };
  for (const pokemon of snapshot.pokemon) push(pokemon.id, pokemon.name, "pokemon");
  for (const set of snapshot.sets) push(set.id, set.name, "set");
  for (const trainer of snapshot.trainers) push(trainer.id, trainer.name, "trainer");
  for (const artist of snapshot.artists) push(artist.id, artist.name, "artist");
  for (const card of snapshot.cardNames) push(card.id, card.name, "card");
  return rows;
}

import { notFound } from "next/navigation";
import { createPosition } from "../../domain/xiangqiEngine.js";
import { XiangqiGame } from "../../components/XiangqiGame";

const FIXTURES = {
  "red-commander": { side: "red", actor: { id: "actor", side: "red", type: "general", position: { x: 4, y: 9 } }, target: { id: "target", side: "black", type: "soldier", position: { x: 4, y: 8 } } },
  "red-advisor": { side: "red", actor: { id: "actor", side: "red", type: "advisor", position: { x: 3, y: 9 } }, target: { id: "target", side: "black", type: "soldier", position: { x: 4, y: 8 } } },
  "red-elephant": { side: "red", actor: { id: "actor", side: "red", type: "elephant", position: { x: 2, y: 9 } }, target: { id: "target", side: "black", type: "soldier", position: { x: 4, y: 7 } } },
  "red-horse": { side: "red", actor: { id: "actor", side: "red", type: "horse", position: { x: 2, y: 7 } }, target: { id: "target", side: "black", type: "soldier", position: { x: 4, y: 6 } } },
  "red-chariot": { side: "red", actor: { id: "actor", side: "red", type: "rook", position: { x: 1, y: 5 } }, target: { id: "target", side: "black", type: "soldier", position: { x: 6, y: 5 } } },
  "red-cannon": { side: "red", actor: { id: "actor", side: "red", type: "cannon", position: { x: 1, y: 5 } }, target: { id: "target", side: "black", type: "soldier", position: { x: 6, y: 5 } }, extras: [{ id: "screen", side: "red", type: "soldier", position: { x: 3, y: 5 } }] },
  "red-pawn": { side: "red", actor: { id: "actor", side: "red", type: "soldier", position: { x: 4, y: 4 } }, target: { id: "target", side: "black", type: "soldier", position: { x: 5, y: 4 } } },
  "black-commander": { side: "black", actor: { id: "actor", side: "black", type: "general", position: { x: 4, y: 0 } }, target: { id: "target", side: "red", type: "soldier", position: { x: 4, y: 1 } } },
  "black-advisor": { side: "black", actor: { id: "actor", side: "black", type: "advisor", position: { x: 5, y: 0 } }, target: { id: "target", side: "red", type: "soldier", position: { x: 4, y: 1 } } },
  "black-elephant": { side: "black", actor: { id: "actor", side: "black", type: "elephant", position: { x: 2, y: 0 } }, target: { id: "target", side: "red", type: "soldier", position: { x: 4, y: 2 } } },
  "black-horse": { side: "black", actor: { id: "actor", side: "black", type: "horse", position: { x: 2, y: 2 } }, target: { id: "target", side: "red", type: "soldier", position: { x: 4, y: 3 } } },
  "black-chariot": { side: "black", actor: { id: "actor", side: "black", type: "rook", position: { x: 7, y: 4 } }, target: { id: "target", side: "red", type: "soldier", position: { x: 2, y: 4 } } },
  "black-cannon": { side: "black", actor: { id: "actor", side: "black", type: "cannon", position: { x: 7, y: 4 } }, target: { id: "target", side: "red", type: "soldier", position: { x: 2, y: 4 } }, extras: [{ id: "screen", side: "black", type: "soldier", position: { x: 5, y: 4 } }] },
  "black-pawn": { side: "black", actor: { id: "actor", side: "black", type: "soldier", position: { x: 4, y: 4 } }, target: { id: "target", side: "red", type: "soldier", position: { x: 4, y: 5 } } },
} as const;

function makeFixture(key: keyof typeof FIXTURES) {
  const fixture = FIXTURES[key];
  return createPosition({
    board: { width: 9, height: 10 },
    sideToMove: fixture.side,
    pieces: [
      ...(fixture.actor.type === "general" && fixture.actor.side === "red" ? [] : [{ id: "red-general", side: "red", type: "general", position: { x: 5, y: 9 } } as const]),
      ...(fixture.actor.type === "general" && fixture.actor.side === "black" ? [] : [{ id: "black-general", side: "black", type: "general", position: { x: 3, y: 0 } } as const]),
      fixture.actor,
      fixture.target,
      ...("extras" in fixture ? fixture.extras : []),
    ],
  });
}

export default async function DirectionalAttacksQaPage({ searchParams }: { searchParams?: Promise<{ scenario?: string }> }) {
  if (process.env.NODE_ENV === "production") notFound();
  const requested = (await searchParams)?.scenario;
  const scenario = requested && requested in FIXTURES ? requested as keyof typeof FIXTURES : "black-pawn";
  const fixture = FIXTURES[scenario];
  return <XiangqiGame initialPosition={makeFixture(scenario)} initialMode="hotseat" initialSelectedPieceId={fixture.actor.id} animationDurationMs={2400} />;
}

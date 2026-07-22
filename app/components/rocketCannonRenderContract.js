export const ROCKET_RENDER_CONTRACT = Object.freeze({
  idle: Object.freeze({ asset: "settled", pose: null, effects: false, transient: false }),
  "aim/fire": Object.freeze({ asset: "rocket-strip", pose: 0, effects: true, transient: true }),
  "rotate/ignite": Object.freeze({ asset: "rocket-strip", pose: 1, effects: true, transient: true }),
  "rocket-flight": Object.freeze({ asset: "rocket-strip", pose: 2, effects: true, transient: true }),
  landing: Object.freeze({ asset: "rocket-strip", pose: 3, effects: true, transient: true }),
  committed: Object.freeze({ asset: "settled", pose: null, effects: false, transient: false }),
});

export function getRocketRenderContract(phase) {
  return ROCKET_RENDER_CONTRACT[phase];
}

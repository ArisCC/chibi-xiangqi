const clamp = (n) => Math.max(0, Math.min(1, n));
const smooth = (n) => { const p = clamp(n); return p * p * (3 - 2 * p); };
const pulse = (p, start, end) => p > start && p < end ? Math.sin(Math.PI * (p - start) / (end - start)) : 0;

/** Renderer-only choreography. The engine commits the original legal action once. */
export function sampleBattleMotion({ type, from, to, progress, capture = false, reducedMotion = false }) {
  const p = clamp(Number.isFinite(progress) ? progress : 0);
  const dx = to.x - from.x, dy = to.y - from.y;
  const distance = Math.hypot(dx, dy);
  const cannonShot = type === "cannon" && capture;
  let travel = smooth(p);
  if (cannonShot) travel = smooth((p - .56) / .44);
  else if (capture) {
    const approach = Math.max(0,(distance-.62)/Math.max(.001,distance));
    travel = p < .5 ? smooth(p/.5)*approach : approach+smooth((p-.78)/.22)*(1-approach);
  }
  const moving = cannonShot ? p > .56 && p < 1 : capture ? p < .5 || p > .78 : p > 0 && p < 1;
  const walking = !moving || travel <= 0 || travel >= 1 ? 0 : Math.sin(Math.PI * travel);
  const stride = reducedMotion || walking === 0 ? 0 : Math.sin(travel * distance * Math.PI * (type === "horse" ? 4 : 6)) * walking;
  const strike = !reducedMotion && capture ? pulse(p, .45, .8) : 0;
  const projectileProgress = clamp((p - .16) / .3);
  const impactAt = cannonShot ? .46 : .63;
  const defeated = capture ? smooth((p - impactAt) / (1 - impactAt)) : 0;
  return {
    progress: p,
    travel,
    x: from.x + dx * travel, y: from.y + dy * travel,
    facing: Math.atan2(dx, dy), stride,
    lift: reducedMotion ? 0 : Math.abs(stride) * (type === "horse" ? .11 : type === "elephant" ? .035 : .045),
    pitch: reducedMotion ? 0 : type === "horse" ? -strike * .24 : type === "elephant" ? strike * .09 : strike * .12,
    roll: reducedMotion ? 0 : stride * (type === "elephant" ? .035 : .065),
    wheelAngle: reducedMotion ? 0 : travel * distance / .14,
    strike,
    recoil: !reducedMotion && cannonShot ? pulse(p, .12, .32) * .16 : 0,
    projectile: { visible: !reducedMotion && cannonShot && p >= .16 && p < .46, progress: projectileProgress, height: Math.sin(projectileProgress * Math.PI) * Math.min(1.65, distance * .3) },
    flash: !reducedMotion && cannonShot ? pulse(p, .13, .22) : 0,
    impact: { visible: !reducedMotion && capture && p >= impactAt && p < impactAt + .2, progress: clamp((p - impactAt) / .2) },
    victimScale: Math.max(.001, 1 - defeated),
    victimTilt: reducedMotion ? 0 : -defeated * 1.25,
    phase: p >= 1 ? "settled" : cannonShot ? (p < .16 ? "aim" : p < .46 ? "projectile" : p < .56 ? "impact" : "advance") : capture ? (p < .45 ? "advance" : p < .78 ? "strike" : "settle") : "walk",
  };
}

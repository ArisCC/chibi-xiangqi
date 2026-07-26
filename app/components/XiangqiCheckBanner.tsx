import type { getCheckPresentation } from "../domain/xiangqiCheckPresentation.js";

type CheckPresentation = NonNullable<ReturnType<typeof getCheckPresentation>>;

export function XiangqiCheckBanner({ presentation }: { presentation: CheckPresentation }) {
  return <div className={`xiangqi-check-banner tone-${presentation.tone}`} role="status" aria-live="assertive"><span>{presentation.title}</span><strong>{presentation.subtitle}</strong></div>;
}

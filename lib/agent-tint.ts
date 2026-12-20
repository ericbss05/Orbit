import { agentPalette } from "@/lib/avatar"

/** Dégradé pastel multicolore dérivé de la palette de l'agent : fond des cartes d'agent. */
export function agentTint(agent: { agentId?: string | null; agentImage?: string | null }) {
  const [a, b, c] = agentPalette(agent)
  const soft = (col: string, pct: number) => `color-mix(in srgb, ${col} ${pct}%, var(--background))`
  return `linear-gradient(135deg, ${soft(a, 18)} 0%, ${soft(b, 14)} 55%, ${soft(c, 22)} 100%)`
}

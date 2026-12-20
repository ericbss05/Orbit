// Avatars générés (orbes), partagés entre la création d'agent, les équipes
// proposées par un agent et leur validation côté serveur.
/** Une couleur d'avatar = une palette de 3 teintes (fond, milieu, reflet) mélangées dans l'orbe. */
export type AvatarPalette = readonly [string, string, string]

/** Groupes de palettes proposés pour l'avatar ; le shuffle tire dans le groupe choisi. */
export const AVATAR_COLOR_GROUPS = [
  { id: "warm", label: "Chaudes", palettes: [
    ["f97316", "ec4899", "fde68a"], ["ef4444", "f97316", "fcd34d"], ["e11d48", "fb7185", "fed7aa"],
    ["d97706", "ef4444", "fef08a"], ["f43f5e", "f59e0b", "fecdd3"], ["ea580c", "db2777", "fde047"],
  ] },
  { id: "cool", label: "Froides", palettes: [
    ["3b82f6", "06b6d4", "e0f2fe"], ["6366f1", "0ea5e9", "cffafe"], ["2563eb", "8b5cf6", "bae6fd"],
    ["0ea5e9", "14b8a6", "ecfeff"], ["4f46e5", "06b6d4", "e0e7ff"], ["0284c7", "34d399", "cffafe"],
  ] },
  { id: "nature", label: "Nature", palettes: [
    ["22c55e", "14b8a6", "ecfccb"], ["65a30d", "facc15", "f7fee7"], ["10b981", "0ea5e9", "d1fae5"],
    ["16a34a", "84cc16", "fef9c3"], ["059669", "a3e635", "dcfce7"], ["8b5e3c", "65a30d", "fde68a"],
  ] },
  { id: "violet", label: "Violets", palettes: [
    ["8b5cf6", "ec4899", "fae8ff"], ["a78bfa", "3b82f6", "ede9fe"], ["c026d3", "f97316", "fce7f3"],
    ["7c3aed", "06b6d4", "ddd6fe"], ["d946ef", "6366f1", "fdf4ff"], ["9333ea", "f43f5e", "f3e8ff"],
  ] },
  { id: "pastel", label: "Pastel", palettes: [
    ["fda4af", "fdba74", "fef9c3"], ["93c5fd", "d8b4fe", "fdf2f8"], ["86efac", "93c5fd", "fefce8"],
    ["fdba74", "f9a8d4", "ecfeff"], ["c4b5fd", "a5f3fc", "fff1f2"], ["fde68a", "86efac", "e0f2fe"],
  ] },
  { id: "neutral", label: "Neutres", palettes: [
    ["64748b", "a8a29e", "f1f5f9"], ["334155", "6b7280", "e2e8f0"], ["78716c", "d6d3d1", "fafaf9"],
    ["475569", "94a3b8", "f8fafc"], ["57534e", "9ca3af", "f5f5f4"], ["52525b", "a1a1aa", "fafafa"],
  ] },
] as const satisfies readonly { id: string; label: string; palettes: readonly AvatarPalette[] }[]

export type AvatarColorGroupId = (typeof AVATAR_COLOR_GROUPS)[number]["id"]

const ALL_PALETTES: readonly AvatarPalette[] = AVATAR_COLOR_GROUPS.flatMap((g) => g.palettes as readonly AvatarPalette[])
/** Couleur principale de chaque palette (validation des propositions d'équipe, repli stable). */
export const AVATAR_COLORS: string[] = ALL_PALETTES.map((p) => p[0])

export const palettesOfGroup = (group: AvatarColorGroupId | "all"): readonly AvatarPalette[] =>
  group === "all" ? ALL_PALETTES : (AVATAR_COLOR_GROUPS.find((g) => g.id === group)!.palettes as readonly AvatarPalette[])

const pick = <T,>(items: readonly T[]) => items[Math.floor(Math.random() * items.length)]

/** Groupe de la palette (par sa couleur principale), pour pré-sélectionner l'onglet à l'édition. */
export function groupOfPalette(colors: readonly string[]): AvatarColorGroupId | "all" {
  const main = colors[0]?.replace("#", "").toLowerCase()
  return AVATAR_COLOR_GROUPS.find((g) => (g.palettes as readonly AvatarPalette[]).some((p) => p[0] === main))?.id ?? "all"
}

/** Nouvel avatar au hasard : nouvelle graine, palette tirée dans le groupe (ou partout), différente de l'actuelle. */
export function shuffleAvatar(group: AvatarColorGroupId | "all", current?: readonly string[]) {
  const key = current?.map((c) => c.replace("#", "").toLowerCase()).join()
  const pool = palettesOfGroup(group)
  const choices = pool.filter((p) => p.join() !== key)
  return { seed: crypto.randomUUID().slice(0, 8), colors: pick(choices.length ? choices : pool) }
}

const clean = (c: string) => c.replace(/^#/, "").toLowerCase()
const isHex = (c: unknown): c is string => typeof c === "string" && /^[0-9a-f]{6}$/i.test(c.replace(/^#/, ""))

/** Déduit deux teintes voisines d'une couleur seule (anciens avatars, propositions d'équipe). */
function trioFrom(hex: string): AvatarPalette {
  const n = parseInt(hex, 16)
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255)
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2
  const d = max - min
  let h = 0
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  h = (h * 60 + 360) % 360
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0
  const hsl = (hh: number, ss: number, ll: number) => {
    const a = ss * Math.min(ll, 1 - ll)
    const f = (k: number) => {
      const x = (k + hh / 30) % 12
      return Math.round(255 * (ll - a * Math.max(-1, Math.min(x - 3, 9 - x, 1)))).toString(16).padStart(2, "0")
    }
    return f(0) + f(8) + f(4)
  }
  return [hex, hsl((h + 40) % 360, Math.max(s, 0.35), Math.min(Math.max(l, 0.45), 0.6)), hsl((h + 15) % 360, 0.9, 0.9)]
}

/**
 * Avatar d'un agent = une orbe (Bloop Orb) multicolore. On stocke un petit descripteur
 * « orb://<seed>?backgroundColor=<hex>&colors=<hex,hex,hex> » dans agentImage : backgroundColor est la couleur
 * principale (lue par agentColor), colors la palette complète ; la graine fait varier la forme du dégradé.
 * Avec une seule couleur, les deux autres teintes en sont déduites.
 */
export function buildAvatarUrl(seed: string, colors?: string | readonly string[]) {
  const params = new URLSearchParams()
  const list = (Array.isArray(colors) ? colors : colors ? [colors] : []).filter(isHex).map(clean)
  if (list.length) {
    const palette = list.length >= 3 ? list.slice(0, 3) : trioFrom(list[0])
    params.set("backgroundColor", palette[0])
    params.set("colors", palette.join(","))
  }
  return `orb://${encodeURIComponent(seed)}?${params.toString()}`
}

/** Vrai pour un descripteur d'orbe, ou un ancien avatar DiceBear (dont on reprend la couleur). */
export function isOrbAvatar(image: string | null | undefined) {
  return !image || image.startsWith("orb://") || image.includes("dicebear.com")
}

/** Graine d'un avatar (descripteur orbe ou ancienne URL DiceBear). */
export function avatarSeedOf(image: string | null | undefined, fallback = "") {
  if (!image) return fallback
  try {
    const url = new URL(image)
    return decodeURIComponent(url.protocol === "orb:" ? url.hostname : url.searchParams.get("seed") ?? fallback)
  } catch {
    return fallback
  }
}

/** Accepte "#a78bfa" ou "a78bfa" ; retombe sur une couleur de la palette. */
export function normalizeAvatarColor(value: unknown, fallbackIndex = 0) {
  const hex = typeof value === "string" ? value.replace(/^#/, "").toLowerCase() : ""
  return /^[0-9a-f]{6}$/.test(hex) ? hex : AVATAR_COLORS[fallbackIndex % AVATAR_COLORS.length]
}

/**
 * Couleur d'un agent : celle de son avatar généré (paramètre backgroundColor) si elle existe,
 * sinon une couleur de la palette choisie de façon stable à partir de son id.
 */
export function agentColor(agent: { agentId?: string | null; agentImage?: string | null }) {
  const fromImage = agent.agentImage?.match(/[?&]backgroundColor=([0-9a-fA-F]{6})/)?.[1]
  if (fromImage) return `#${fromImage.toLowerCase()}`
  const id = agent.agentId ?? ""
  let hash = 0
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0
  return `#${AVATAR_COLORS[hash % AVATAR_COLORS.length]}`
}

/** Les 3 couleurs (« #hex ») de l'orbe d'un agent : palette stockée, sinon déduite de sa couleur principale. */
export function agentPalette(agent: { agentId?: string | null; agentImage?: string | null }): [string, string, string] {
  const stored = agent.agentImage?.match(/[?&]colors=([0-9a-fA-F,]+)/)?.[1]?.split(",")
  if (stored && stored.length >= 3 && stored.slice(0, 3).every(isHex)) return stored.slice(0, 3).map((c) => `#${clean(c)}`) as [string, string, string]
  return trioFrom(clean(agentColor(agent))).map((c) => `#${c}`) as [string, string, string]
}

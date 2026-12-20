"use client"

import dynamic from "next/dynamic"
import { useEffect, useRef, useState } from "react"

import { agentPalette, avatarSeedOf } from "@/lib/avatar"
import { cn } from "@/lib/utils"
import { BloopState } from "@/components/orb/bloop/types"

// Le shader WebGPU n'est chargé que si une orbe animée est demandée (et jamais côté serveur).
const OrbBloop = dynamic(() => import("@/components/orb/bloop").then((m) => m.OrbBloop), { ssr: false })

type Rgb = [number, number, number]

const hexToRgb = (hex: string): Rgb => {
  const h = hex.replace("#", "")
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb
}
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb
const css = (c: Rgb) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`
const WHITE: Rgb = [1, 1, 1]

/** Palette de l'orbe dérivée de la couleur de l'agent. */
function paletteFor([c1, c2, c3]: [string, string, string]) {
  const low = hexToRgb(c1), mid = hexToRgb(c2), glow = hexToRgb(c3)
  return { main: mix(glow, WHITE, 0.6), low, mid, high: mix(glow, WHITE, 0.4) }
}

const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)

type Mode = "pending" | "live" | "static"

/**
 * Toute orbe visible est une vraie orbe Bloop (WebGPU). Elle n'est montée que tant qu'elle est à l'écran
 * (une orbe hors écran n'est pas vue : son emplacement reste vide, de même taille). Le disque dégradé ne sert
 * que si le navigateur n'a pas WebGPU du tout.
 */
function useOrbMode(ref: React.RefObject<HTMLElement | null>): Mode {
  const [mode, setMode] = useState<Mode>("pending")
  useEffect(() => {
    if (!("gpu" in navigator)) {
      setMode("static")
      return
    }
    const el = ref.current
    if (!el) return
    const observer = new IntersectionObserver(
      ([entry]) => setMode(entry.isIntersecting ? "live" : "pending"),
      { rootMargin: "120px" }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref])
  return mode
}

export type OrbAgent = { agentId?: string | null; name?: string | null; agentImage?: string | null }

/** Le disque de l'orbe occupe ~60 % de son canevas : on agrandit le canevas pour que l'orbe fasse `size`. */
const ORB_FILL = 0.6

/**
 * Avatar d'un agent : l'orbe Bloop, teintée de la couleur de l'agent, sans cadre autour.
 * Repli (WebGPU absent ou trop d'orbes à l'écran) : disque dégradé de mêmes couleurs.
 */
export function AgentOrb({
  agent, size = 28, state = BloopState.idle, className,
}: {
  agent: OrbAgent
  size?: number
  state?: (typeof BloopState)[keyof typeof BloopState]
  className?: string
}) {
  const holder = useRef<HTMLSpanElement>(null)
  const mode = useOrbMode(holder)

  const colors = agentPalette({ agentId: agent.agentId, agentImage: agent.agentImage })
  const palette = paletteFor(colors)

  if (mode === "live") {
    // Pas de cadre : le canevas est transparent et déborde de sa boîte sans être rogné.
    return (
      <span
        ref={holder}
        role="img"
        aria-label={agent.name ?? "Agent"}
        className={cn("relative inline-block shrink-0", className)}
        style={{ width: size, height: size }}
      >
        <OrbBloop
          size={Math.round(size / ORB_FILL)}
          state={state}
          demoMode
          audioMode="ambient"
          bloopColorMain={palette.main}
          bloopColorLow={palette.low}
          bloopColorMid={palette.mid}
          bloopColorHigh={palette.high}
          watercolorStrength={0.5}
          style={{ position: "absolute", left: "50%", top: "50%", transform: "translate(-50%, -50%)", maxWidth: "none" }}
        />
      </span>
    )
  }

  // « pending » : emplacement vide de même taille (évite tout clignotement entre disque et orbe).
  if (mode === "pending") {
    return <span ref={holder} aria-hidden className={cn("inline-block shrink-0", className)} style={{ width: size, height: size }} />
  }

  const seed = hash(avatarSeedOf(agent.agentImage, agent.agentId ?? agent.name ?? ""))
  const cx = 24 + (seed % 17)
  const cy = 22 + ((seed >> 4) % 15)
  return (
    <span
      ref={holder}
      role="img"
      aria-label={agent.name ?? "Agent"}
      className={cn("inline-block shrink-0 rounded-full", className)}
      style={{
        width: size,
        height: size,
        background: [
          `radial-gradient(circle at ${cx}% ${cy}%, ${css(palette.high)} 0%, transparent 52%)`,
          `radial-gradient(circle at ${100 - cx}% ${100 - cy}%, ${css(palette.mid)} 0%, transparent 70%)`,
          css(palette.low),
        ].join(", "),
      }}
    />
  )
}

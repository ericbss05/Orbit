"use client"

import axios from "axios"
import { useCallback, useEffect, useRef, useState } from "react"

const POLL_MS = 20_000

/**
 * Conversations non lues (point bleu). La conversation ouverte est marquée lue dès qu'elle est visible
 * à l'écran, et au moment où on la quitte (pour ne pas laisser de point sur ce qu'on vient de lire).
 */
export function useUnread(active: { kind: "agent" | "channel"; id: string } | null) {
  const [unread, setUnread] = useState<Set<string>>(new Set())
  const activeKey = active ? `${active.kind}:${active.id}` : null
  const activeRef = useRef(activeKey)
  activeRef.current = activeKey

  const markRead = useCallback(async (key: string) => {
    const [kind, ...rest] = key.split(":")
    setUnread((current) => {
      if (!current.has(key)) return current
      const next = new Set(current)
      next.delete(key)
      return next
    })
    try {
      await axios.post("/api/reads", { kind, id: rest.join(":") })
    } catch {}
  }, [])

  const refresh = useCallback(async () => {
    try {
      const { data } = await axios.get<{ unread: string[] }>("/api/reads")
      const visible = document.visibilityState === "visible"
      const current = activeRef.current
      const next = new Set(data.unread)

      // La conversation affichée est en train d'être lue : pas de point, et on la marque lue.
      if (current && next.has(current) && visible) {
        next.delete(current)
        markRead(current)
      }
      setUnread(next)
    } catch {}
  }, [markRead])

  useEffect(() => {
    refresh()
    const timer = window.setInterval(refresh, POLL_MS)
    const onFocus = () => refresh()
    window.addEventListener("focus", onFocus)
    document.addEventListener("visibilitychange", onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("focus", onFocus)
      document.removeEventListener("visibilitychange", onFocus)
    }
  }, [refresh])

  // Ouverture d'une conversation = lue ; en la quittant, on la marque de nouveau (messages reçus pendant qu'on la lisait).
  useEffect(() => {
    if (!activeKey) return
    markRead(activeKey)
    return () => {
      markRead(activeKey)
    }
  }, [activeKey, markRead])

  return unread
}

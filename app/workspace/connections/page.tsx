"use client"

import axios, { AxiosError } from "axios"
import { CheckIcon, Loader2Icon, PlugIcon, UnplugIcon, WrenchIcon } from "lucide-react"
import { useCallback, useEffect, useMemo, useState } from "react"

import { ActionPermissions } from "@/components/custom/agent-space/ActionPermissions"
import { Button } from "@/components/ui/button"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { toast } from "@/components/ui/toast"

type ConnectionTool = {
  slug: string
  name: string
  description: string
  icon: string
  category: string
  isConnected: boolean
}

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms))
const errorText = (e: unknown, fallback: string) =>
  e instanceof AxiosError && typeof e.response?.data?.error === "string" ? e.response.data.error : fallback

/** Connexions du compte : le catalogue vient de la table `tools`, l'état de connexion de Composio. */
export default function ConnectionsPage() {
  const [tools, setTools] = useState<ConnectionTool[] | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const load = useCallback(async () => {
    const { data } = await axios.get<{ tools: ConnectionTool[] }>("/api/connections")
    setTools(data.tools)
  }, [])

  useEffect(() => {
    load().catch(() => setTools([]))
  }, [load])

  const setConnected = (slug: string, isConnected: boolean) =>
    setTools((current) => current?.map((t) => (t.slug === slug ? { ...t, isConnected } : t)) ?? current)

  const connect = async (tool: ConnectionTool) => {
    setBusy(tool.slug)
    // Ouverte tout de suite depuis le clic, pour que le navigateur ne la bloque pas.
    const popup = window.open("", `connect-${tool.slug}`, "popup,width=560,height=720")
    try {
      const { data } = await axios.post<{ redirectUrl: string }>("/api/connections", { toolkitSlug: tool.slug })
      if (!popup) {
        window.location.assign(data.redirectUrl)
        return
      }
      popup.location.assign(data.redirectUrl)
      popup.focus()

      const status = async () =>
        (await axios.get<{ isConnected: boolean }>("/api/connections", { params: { toolkitSlug: tool.slug } })).data.isConnected

      const startedAt = Date.now()
      let connected = false
      while (Date.now() - startedAt < 2 * 60 * 1000 && !connected) {
        await wait(1500)
        connected = await status()
        if (!connected && popup.closed) break
      }
      connected = connected || (await status())

      if (connected) {
        popup.close()
        setConnected(tool.slug, true)
        toast.add({ title: `${tool.name} connecté`, description: "Vos agents peuvent maintenant l'utiliser.", type: "success" })
      } else {
        toast.add({ title: `${tool.name} non connecté`, description: "L'autorisation n'a pas abouti. Réessayez.", type: "warning" })
      }
    } catch (error) {
      popup?.close()
      toast.add({ title: `Connexion de ${tool.name} impossible`, description: errorText(error, "Impossible de lancer l'autorisation."), type: "error" })
    } finally {
      setBusy(null)
    }
  }

  const disconnect = async (tool: ConnectionTool) => {
    setBusy(tool.slug)
    try {
      await axios.delete("/api/connections", { data: { toolkitSlug: tool.slug } })
      setConnected(tool.slug, false)
      toast.add({ title: `${tool.name} déconnecté`, description: "Vos agents n'y ont plus accès.", type: "success" })
    } catch (error) {
      toast.add({ title: `Déconnexion de ${tool.name} impossible`, description: errorText(error, "Impossible de déconnecter le compte."), type: "error" })
    } finally {
      setBusy(null)
    }
  }

  const byCategory = useMemo(() => {
    const groups = new Map<string, ConnectionTool[]>()
    for (const tool of tools ?? []) groups.set(tool.category, [...(groups.get(tool.category) ?? []), tool])
    return [...groups.entries()]
  }, [tools])

  return (
    <main className="min-h-svh bg-background lg:h-svh lg:overflow-y-auto">
      <div className="px-4 pt-3">
        <SidebarTrigger className="text-foreground" />
      </div>

      <div className="mx-auto max-w-5xl px-6 pb-16 pt-8 sm:px-8">
        <h1 className="text-3xl font-semibold tracking-tight">Connexions</h1>
        <p className="mt-2 text-muted-foreground">
          Les comptes que vos agents peuvent utiliser. Une connexion vaut pour tous vos agents ; vous pouvez ensuite
          restreindre les outils de chaque agent.
        </p>

        {tools === null ? (
          <div className="mt-8 grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-32 rounded-2xl" />
            ))}
          </div>
        ) : tools.length === 0 ? (
          <p className="mt-8 rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
            Aucun outil disponible pour le moment.
          </p>
        ) : (
          byCategory.map(([category, items]) => (
            <section key={category} className="mt-10">
              <h2 className="text-lg font-semibold tracking-tight">{category}</h2>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {items.map((tool) => (
                  <article key={tool.slug} className="flex flex-col gap-3 rounded-2xl border bg-background p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-muted/50">
                        {tool.icon ? <img src={tool.icon} alt="" className="size-6 object-contain" /> : <WrenchIcon className="size-4 text-muted-foreground" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-medium">{tool.name}</h3>
                          {tool.isConnected && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600">
                              <CheckIcon className="size-3.5" /> Connecté
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{tool.description}</p>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        variant={tool.isConnected ? "outline" : "default"}
                        className="rounded-lg"
                        disabled={busy === tool.slug}
                        onClick={() => (tool.isConnected ? disconnect(tool) : connect(tool))}
                      >
                        {busy === tool.slug ? <Loader2Icon className="animate-spin" /> : tool.isConnected ? <UnplugIcon /> : <PlugIcon />}
                        {tool.isConnected ? "Déconnecter" : "Connecter"}
                      </Button>
                    </div>

                    <ActionPermissions toolSlug={tool.slug} />
                  </article>
                ))}
              </div>
            </section>
          ))
        )}
      </div>
    </main>
  )
}

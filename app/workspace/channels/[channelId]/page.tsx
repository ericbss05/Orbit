"use client"
import { ChatPanel, type ChannelInfo } from "@/components/custom/agent-space/ChatPanel"
import { Skeleton } from "@/components/ui/skeleton"
import axios from "axios"
import { useParams } from "next/navigation"
import { useEffect, useState } from "react"

export default function ChannelSpace() {
    const { channelId } = useParams<{ channelId: string }>()
    const [channel, setChannel] = useState<ChannelInfo | null>(null)
    const [notFound, setNotFound] = useState(false)

    useEffect(() => {
        if (!channelId) return
        let ignore = false
        const load = () =>
            axios
                .get<{ channel: ChannelInfo }>(`/api/channels/${encodeURIComponent(channelId)}`)
                .then(({ data }) => !ignore && setChannel(data.channel))
                .catch(() => !ignore && setNotFound(true))

        setChannel(null)
        setNotFound(false)
        load()
        // Rafraîchit l'en-tête quand le channel est modifié depuis la sidebar (sans recréer le chat).
        window.addEventListener("channels-changed", load)
        return () => {
            ignore = true
            window.removeEventListener("channels-changed", load)
        }
    }, [channelId])

    return (
        <main className="grid min-h-svh min-w-0 bg-background lg:h-svh lg:overflow-hidden">
            {channel ? (
                // `key` : un autre channel repart d'un état de chat vierge.
                <ChatPanel key={channel.id} channel={channel} />
            ) : notFound ? (
                <p className="m-auto text-sm text-muted-foreground">Channel not found.</p>
            ) : (
                <div className="space-y-3 p-7">
                    <Skeleton className="h-9 w-48" />
                    <Skeleton className="h-4 w-72" />
                </div>
            )}
        </main>
    )
}

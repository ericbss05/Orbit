import type { ChatEventHandler } from "@/lib/chat-events";

import { AsyncLocalStorage } from "node:async_hooks";

const abortStore = new AsyncLocalStorage<AbortSignal>();

/** Signal d'arrêt de la requête en cours : déclenché quand l'utilisateur clique sur « Stop » (connexion fermée). */
export function currentAbortSignal(): AbortSignal | undefined {
    return abortStore.getStore();
}

/** True si le client demande un flux d'événements plutôt qu'une réponse JSON unique. */
export function wantsStream(req: Request) {
    return (req.headers.get("accept") ?? "").includes("application/x-ndjson");
}

/**
 * Réponse NDJSON : une ligne JSON par événement en direct, puis une ligne finale
 * `{ type: "result", status, body }` avec le résultat habituel de la route.
 */
export function ndjsonResponse(run: (onEvent: ChatEventHandler) => Promise<{ status: number; body: unknown }>) {
    const encoder = new TextEncoder();
    const controller = new AbortController();

    const stream = new ReadableStream({
        async start(stream) {
            let open = true;
            const send = (value: unknown) => {
                if (!open) return;
                try {
                    stream.enqueue(encoder.encode(JSON.stringify(value) + "\n"));
                } catch {
                    open = false; // le client a fermé la connexion
                }
            };

            try {
                const { status, body } = await abortStore.run(controller.signal, () => run((event) => send(event)));
                send({ type: "result", status, body });
            } catch (error) {
                console.error("Streamed chat failed", error);
                send({ type: "result", status: 500, body: { error: "Unexpected error" } });
            } finally {
                if (open) stream.close();
            }
        },
        // Le client a fermé la connexion (bouton « Stop », changement de page) : on coupe l'agent.
        cancel() {
            controller.abort();
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    });
}

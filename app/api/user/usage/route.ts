import { getServerSession } from "next-auth";
import { NextResponse } from "next/server";
import { authOptions } from "../../auth/[...nextauth]/route";
import { getPlanUsage, getRoutineUsage, getSearchUsage, getTokenUsage } from "@/lib/limits";
import { userStorageBytes } from "@/lib/attachments";
import { MAX_USER_STORAGE_BYTES } from "@/lib/attachment-types";

/** Consommation de l'utilisateur : tokens (5 h / semaine), quotas du jour (UTC) et stockage de fichiers. */
export async function GET() {
    const session = await getServerSession(authOptions);
    const email = session?.user?.email;
    if (!email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const [tokens, searches, plans, routines, storage] = await Promise.all([
        getTokenUsage(email),
        getSearchUsage(email),
        getPlanUsage(email),
        getRoutineUsage(email),
        userStorageBytes(email).catch(() => 0),
    ]);

    return NextResponse.json({
        tokens,
        daily: { searches, plans, routines, resetsAt: new Date(new Date().setUTCHours(24, 0, 0, 0)).toISOString() },
        storage: { used: storage, limit: MAX_USER_STORAGE_BYTES },
    });
}

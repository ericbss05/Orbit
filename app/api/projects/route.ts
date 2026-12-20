import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../auth/[...nextauth]/route";
import { createProject, listProjects } from "@/lib/projects";

export async function GET() {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await listProjects(session.user.email);
    return NextResponse.json(body, { status });
}

/** Body : { name, description?, instructions? } */
export async function POST(req: NextRequest) {
    const session = await getServerSession(authOptions);
    if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await createProject(session.user.email, await req.json().catch(() => null));
    return NextResponse.json(body, { status });
}

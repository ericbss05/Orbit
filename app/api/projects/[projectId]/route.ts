import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "../../auth/[...nextauth]/route";
import { deleteProject, getProject, updateProject } from "@/lib/projects";

type Ctx = { params: Promise<{ projectId: string }> };
const email = async () => (await getServerSession(authOptions))?.user?.email ?? null;

export async function GET(_req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await getProject((await params).projectId, userEmail);
    return NextResponse.json(body, { status });
}

export async function PATCH(req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await updateProject((await params).projectId, userEmail, await req.json().catch(() => null));
    return NextResponse.json(body, { status });
}

export async function DELETE(_req: NextRequest, { params }: Ctx) {
    const userEmail = await email();
    if (!userEmail) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    const { status, body } = await deleteProject((await params).projectId, userEmail);
    return NextResponse.json(body, { status });
}

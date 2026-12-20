import { authOptions } from "@/app/api/auth/[...nextauth]/route";
import { stopRoutineExecution } from "@/lib/routines/stop";
import { getServerSession } from "next-auth";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const schema = z.object({ agentId: z.string().min(1), routineId: z.string().min(1) });

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Missing agentId or routineId" }, { status: 400 });

  const result = await stopRoutineExecution({ ...parsed.data, userEmail: session.user.email });
  if ("error" in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result);
}

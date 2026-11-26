import { cu, DEFAULT_SECTION_ID, isSectionId, jsonError, mapTask, QA_LIST_ID, SECTIONS } from "@/lib/clickup";

export const dynamic = "force-dynamic";

// GET: subtasks of every section (parent task), open and closed
export async function GET() {
  try {
    const parents = await Promise.all(
      SECTIONS.map((s) =>
        cu<any>(`/task/${s.id}?include_subtasks=true`).then(
          (t) => ({ ok: true as const, s, t }),
          (e) => ({ ok: false as const, s, error: e instanceof Error ? e.message : String(e) }),
        ),
      ),
    );
    if (parents.every((p) => !p.ok)) throw new Error((parents[0] as any).error);

    const sections = parents.map((p) => ({
      id: p.s.id,
      name: p.ok ? p.t.name || p.s.name : p.s.name,
      url: p.ok ? p.t.url : `https://app.clickup.com/t/${p.s.id}`,
      error: p.ok ? null : p.error,
      isDefault: p.s.id === DEFAULT_SECTION_ID,
    }));
    const tasks = parents.flatMap((p) =>
      p.ok ? (p.t.subtasks || []).map((st: any) => ({ ...mapTask(st), parentId: p.s.id })) : [],
    );

    // Statuses available on the list, so the UI can filter and colour them.
    let statuses: { status: string; color: string; orderindex: number }[] = [];
    try {
      const list = await cu<any>(`/list/${QA_LIST_ID}`);
      statuses = (list.statuses || []).map((s: any) => ({
        status: s.status,
        color: s.color,
        orderindex: s.orderindex,
      }));
    } catch {
      /* non-blocking */
    }

    return Response.json({ sections, defaultSection: DEFAULT_SECTION_ID, statuses, tasks, fetchedAt: Date.now() });
  } catch (e) {
    return jsonError(e);
  }
}

// POST: create a new subtask under a section (Cleaning and Polishing unless another is picked)
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const name = String(body.name || "").trim();
    if (!name) return jsonError(new Error("A title is required"), 400);
    const parent = body.parentId ? String(body.parentId) : DEFAULT_SECTION_ID;
    if (!isSectionId(parent)) return jsonError(new Error("Unknown section"), 400);

    const payload: Record<string, unknown> = {
      name,
      parent,
      markdown_content: String(body.description || ""),
    };
    if (Array.isArray(body.assignees) && body.assignees.length) {
      payload.assignees = body.assignees.map(Number).filter(Boolean);
    }
    if (body.priority) payload.priority = Number(body.priority); // 1 urgent · 2 high · 3 normal · 4 low
    if (body.status) payload.status = String(body.status);
    if (body.reporter) {
      payload.markdown_content =
        `${payload.markdown_content}\n\n_Reported by ${String(body.reporter)} via the ADVC QA board_`.trim();
    }

    const created = await cu<any>(`/list/${QA_LIST_ID}/task`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return Response.json({ task: { ...mapTask(created), parentId: parent } }, { status: 201 });
  } catch (e) {
    return jsonError(e);
  }
}

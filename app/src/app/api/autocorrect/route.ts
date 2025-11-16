import { NextResponse } from "next/server";
import { runStructuredPrompt } from "@/lib/openai";
import { Citation, MindMapNodeData } from "@/lib/types";

type RequestBody = {
  node?: MindMapNodeData;
  globalCitations?: Citation[];
  notes?: string;
};

type AutoCorrectResponse = {
  node: MindMapNodeData;
  citations: Citation[];
};

export async function POST(request: Request) {
  const { node, globalCitations = [], notes }: RequestBody = await request.json();

  if (!node) {
    return NextResponse.json({ error: "Node is required." }, { status: 400 });
  }

  const prompt = `
You are refining a single node within a mind-map for medical revision.
Ensure the explanation is medically accurate, concise, and grounded in reputable primary sources.

Original Notes Context (optional):
${notes ?? "Not provided"}

Node needing correction:
${JSON.stringify(node, null, 2)}

Known citations from other nodes:
${JSON.stringify(globalCitations, null, 2)}

Respond strictly in JSON with shape:
{
  "node": {
    "id": "...",
    "title": "...",
    "summary": "...",
    "category": "...",
    "citations": [{ "id": "...", "title": "...", "url": "...", "source": "...", "snippet": "..." }],
    "status": "verified",
    "autoCorrected": true
  },
  "citations": [ ...deduplicated citations matching the node... ]
}
`;

  const structured = await runStructuredPrompt<AutoCorrectResponse>(prompt);

  if (!structured) {
    const fallback: AutoCorrectResponse = {
      node: {
        ...node,
        status: "needs_review",
        autoCorrected: true,
      },
      citations: node.citations,
    };

    return NextResponse.json(fallback);
  }

  return NextResponse.json(structured);
}

import { NextResponse } from "next/server";
import { mockMindMap } from "@/lib/mock-data";
import { runStructuredPrompt } from "@/lib/openai";
import { MindMapPayload } from "@/lib/types";

type RequestBody = {
  notes?: string;
  focus?: string;
};

export async function POST(request: Request) {
  const { notes, focus }: RequestBody = await request.json();

  if (!notes || notes.trim().length === 0) {
    return NextResponse.json(
      { error: "Notes text is required to generate a mind map." },
      { status: 400 },
    );
  }

  const trimmed = notes.slice(0, 18_000);

  const structured = await runStructuredPrompt<MindMapPayload>(`
You are a medical expert who builds directed mind-maps from lecture notes.

INPUT NOTES:
${trimmed}

FOCUS (optional): ${focus ?? "Not provided"}

Create a JSON object with fields: nodes, edges, citations.

Each node must have: id (kebab-case), title, summary (max 2 sentences), category, status ("pending"), citations (array of {id, title, url, source?, snippet?}).
The central concept should be the first node in the array.
Edges must be directional and describe a relationship label between nodes.
Include a citations array that deduplicates key references from all nodes with medically reputable sources (nih.gov, cdc.gov, who.int, nejm.org, lancet.com, nature.com, mayoclinic.org, medscape.com).`);

  const payload = structured ?? mockMindMap;

  return NextResponse.json(payload);
}

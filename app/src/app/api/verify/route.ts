import { NextResponse } from "next/server";
import { Citation, MindMapNodeData } from "@/lib/types";

type RequestBody = {
  nodes?: MindMapNodeData[];
};

const ALLOWED_DOMAINS = [
  "nih.gov",
  "cdc.gov",
  "who.int",
  "nejm.org",
  "thelancet.com",
  "nature.com",
  "mayoclinic.org",
  "medscape.com",
  "medlineplus.gov",
  "bmj.com",
];

type DuckDuckGoResult = {
  Heading?: string;
  AbstractText?: string;
  AbstractURL?: string;
  AbstractSource?: string;
  RelatedTopics?: Array<
    {
      Text?: string;
      FirstURL?: string;
      Icon?: { URL?: string };
    } & { Topics?: DuckDuckGoResult["RelatedTopics"] }
  >;
};

function dedupeCitations(list: Citation[]): Citation[] {
  const map = new Map<string, Citation>();
  list.forEach((item) => {
    if (!map.has(item.url)) {
      map.set(item.url, item);
    }
  });
  return [...map.values()];
}

function isAllowed(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const hostname = new URL(url).hostname.toLowerCase();
    return ALLOWED_DOMAINS.some((domain) => hostname.endsWith(domain));
  } catch {
    return false;
  }
}

function collectTopics(topics: NonNullable<DuckDuckGoResult["RelatedTopics"]>): Citation[] {
  const citations: Citation[] = [];

  for (const topic of topics) {
    if (topic?.FirstURL && isAllowed(topic.FirstURL)) {
      citations.push({
        id: topic.FirstURL,
        title: topic.Text ?? topic.FirstURL,
        url: topic.FirstURL,
      });
    }

    if (Array.isArray(topic?.Topics) && topic.Topics.length > 0) {
      citations.push(...collectTopics(topic.Topics));
    }
  }

  return citations;
}

async function fetchCitations(query: string): Promise<Citation[]> {
  const url = new URL("https://api.duckduckgo.com/");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("no_redirect", "1");
  url.searchParams.set("no_html", "1");

  const response = await fetch(url, {
    headers: {
      "User-Agent": "MedMindMap/1.0 (+https://agentic-ac145358.vercel.app)",
    },
    next: { revalidate: 60 * 60 },
  });

  if (!response.ok) {
    return [];
  }

  const data = (await response.json()) as DuckDuckGoResult;
  const citations: Citation[] = [];

  if (isAllowed(data.AbstractURL)) {
    citations.push({
      id: data.AbstractURL!,
      title: data.Heading ?? data.AbstractSource ?? "Reference",
      url: data.AbstractURL!,
      snippet: data.AbstractText,
      source: data.AbstractSource,
    });
  }

  if (data.RelatedTopics?.length) {
    citations.push(...collectTopics(data.RelatedTopics));
  }

  return dedupeCitations(citations).slice(0, 3);
}

export async function POST(request: Request) {
  const { nodes }: RequestBody = await request.json();

  if (!nodes || nodes.length === 0) {
    return NextResponse.json(
      { error: "No nodes were provided for verification." },
      { status: 400 },
    );
  }

  const results = await Promise.all(
    nodes.map(async (node) => {
      const query = `${node.title} ${node.summary}`.slice(0, 320);
      try {
        const citations = await fetchCitations(query);

        const status = citations.length > 0 ? "verified" : "needs_review";

        return {
          ...node,
          citations: dedupeCitations([...node.citations, ...citations]),
          status,
        } satisfies MindMapNodeData;
      } catch (error) {
        console.error("Verification failed", error);
        return {
          ...node,
          status: "needs_review" as const,
          citations: node.citations,
        };
      }
    }),
  );

  const aggregated = dedupeCitations(results.flatMap((node) => node.citations));

  return NextResponse.json({
    nodes: results,
    citations: aggregated,
  });
}

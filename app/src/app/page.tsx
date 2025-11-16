"use client";

import { ChangeEvent, useCallback, useMemo, useRef, useState } from "react";
import ReactFlow, {
  Background,
  Controls,
  Edge,
  EdgeChange,
  MiniMap,
  Node,
  NodeProps,
  ReactFlowInstance,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  Connection,
  MarkerType,
  Position,
  ReactFlowProvider,
  NodeChange,
} from "reactflow";
import { toJpeg, toPng } from "html-to-image";
import jsPDF from "jspdf";
import "reactflow/dist/style.css";
import { extractTextFromPdf } from "@/lib/pdf";
import { Citation, MindMapEdge, MindMapNodeData, MindMapPayload } from "@/lib/types";

type FlowNode = Node<MindMapNodeData>;
type FlowEdge = Edge;

function statusHue(status?: MindMapNodeData["status"]) {
  switch (status) {
    case "verified":
      return "linear-gradient(90deg, rgba(74,222,128,0.25), rgba(34,197,94,0.15))";
    case "needs_review":
      return "linear-gradient(90deg, rgba(248,113,113,0.25), rgba(248,113,113,0.15))";
    default:
      return "linear-gradient(90deg, rgba(56,189,248,0.2), rgba(14,165,233,0.05))";
  }
}

function statusLabel(status?: MindMapNodeData["status"]) {
  switch (status) {
    case "verified":
      return "Medically Verified";
    case "needs_review":
      return "Needs Review";
    default:
      return "Pending Verification";
  }
}

function MindMapNodeComponent({ data, selected }: NodeProps<MindMapNodeData>) {
  return (
    <div
      style={{
        background: statusHue(data.status),
        borderRadius: 16,
        border: selected ? "2px solid rgba(56,189,248,0.8)" : "1px solid rgba(148,163,184,0.25)",
        padding: "14px 18px",
        boxShadow:
          "0 16px 60px rgba(8, 47, 73, 0.35), inset 0 0 1px rgba(148, 163, 184, 0.35)",
        minWidth: 220,
        maxWidth: 340,
        color: "var(--foreground)",
      }}
    >
      <div
        style={{
          fontSize: 13,
          textTransform: "uppercase",
          letterSpacing: 1.2,
          color: "var(--muted)",
          marginBottom: 6,
        }}
      >
        {data.category ?? "Concept"}
      </div>
      <div
        style={{
          fontWeight: 600,
          fontSize: 18,
          marginBottom: 8,
        }}
      >
        {data.title}
      </div>
      <p
        style={{
          fontSize: 14,
          lineHeight: 1.5,
          color: "rgba(226, 232, 240, 0.85)",
        }}
      >
        {data.summary}
      </p>
      <div
        style={{
          marginTop: 10,
          fontSize: 12,
          display: "inline-flex",
          padding: "4px 10px",
          borderRadius: 999,
          border: "1px solid rgba(148,163,184,0.35)",
          background: "rgba(148,163,184,0.05)",
          color:
            data.status === "verified"
              ? "rgba(74, 222, 128, 0.9)"
              : data.status === "needs_review"
                ? "rgba(248, 113, 113, 0.9)"
                : "rgba(125, 211, 252, 0.9)",
        }}
      >
        {statusLabel(data.status)}
      </div>
    </div>
  );
}

const nodeTypes = {
  concept: MindMapNodeComponent,
};

function buildFlowNodes(nodes: MindMapNodeData[]): FlowNode[] {
  if (nodes.length === 0) return [];
  const radius = Math.max(280, 120 + nodes.length * 26);

  return nodes.map((node, index) => {
    const angle = (index / nodes.length) * Math.PI * 2;
    const isRoot = index === 0;
    return {
      id: node.id,
      type: "concept",
      data: node,
      position: {
        x: isRoot ? 0 : Math.cos(angle) * radius,
        y: isRoot ? 0 : Math.sin(angle) * radius,
      },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
    };
  });
}

function buildFlowEdges(edges: MindMapEdge[]): FlowEdge[] {
  return edges.map((edge) => ({
    id: edge.id,
    source: edge.source,
    target: edge.target,
    label: edge.label,
    style: {
      stroke: "rgba(148,163,184,0.55)",
      strokeWidth: 2,
    },
    labelStyle: {
      fill: "rgba(186, 230, 253, 0.85)",
      fontWeight: 500,
      fontSize: 12,
    },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: "rgba(148,163,184,0.55)",
      width: 18,
      height: 18,
    },
  }));
}

function downloadBlob(dataUrl: string, filename: string) {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function formatCitation(citation: Citation) {
  let source = citation.source;
  if (!source) {
    try {
      source = new URL(citation.url).hostname;
    } catch {
      source = "Reference";
    }
  }
  return `${citation.title} · ${source}`;
}

function MindMapContent() {
  const [flowNodes, setFlowNodes] = useState<FlowNode[]>([]);
  const [flowEdges, setFlowEdges] = useState<FlowEdge[]>([]);
  const [citations, setCitations] = useState<Citation[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [notesText, setNotesText] = useState<string>("");
  const [isParsing, setIsParsing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [lastError, setLastError] = useState<string | null>(null);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance | null>(null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selectedNode = useMemo(
    () => flowNodes.find((node) => node.id === selectedNodeId),
    [flowNodes, selectedNodeId],
  );

  const handleNodesChange = useCallback((changes: NodeChange[]) => {
      setFlowNodes((nds) => applyNodeChanges(changes, nds));
    },
    [],
  );

  const handleEdgesChange = useCallback((changes: EdgeChange[]) => {
      setFlowEdges((eds) => applyEdgeChanges(changes, eds));
    },
    [],
  );

  const handleConnect = useCallback((connection: Connection) => {
    setFlowEdges((eds) => {
      const edge: Edge = {
        id: `edge-${Date.now()}-${Math.round(Math.random() * 10_000)}`,
        source: connection.source ?? "",
        target: connection.target ?? "",
        label: "Related",
        markerEnd: { type: MarkerType.ArrowClosed, color: "rgba(148,163,184,0.6)" },
        style: { stroke: "rgba(148,163,184,0.6)", strokeWidth: 2 },
      };
      return addEdge(edge, eds);
    });
  }, []);

  const handleUpload = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      setIsParsing(true);
      setStatusMessage("Extracting text from PDF…");
      setLastError(null);

      try {
        const text = await extractTextFromPdf(file);
        setNotesText(text);
        setStatusMessage(`Extracted ${text.length.toLocaleString()} characters of notes.`);
      } catch (error) {
        console.error(error);
        setLastError("Failed to read PDF. Please ensure the file is not encrypted.");
      } finally {
        setIsParsing(false);
      }
    },
    [],
  );

  const loadMindMap = useCallback(async () => {
    if (!notesText) {
      setLastError("Upload a notes PDF to begin.");
      return;
    }

    setIsGenerating(true);
    setStatusMessage("Generating AI-assisted mind map…");
    setLastError(null);

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: notesText }),
      });

      if (!response.ok) {
        throw new Error("Generation request failed");
      }

      const payload = (await response.json()) as MindMapPayload;
      const nodes = buildFlowNodes(payload.nodes);
      const edges = buildFlowEdges(payload.edges);

      setFlowNodes(nodes);
      setFlowEdges(edges);
      setCitations(payload.citations);
      setSelectedNodeId(payload.nodes.at(0)?.id ?? null);
      setStatusMessage("Mind map ready. You can drag nodes or edit details below.");
      setTimeout(() => {
        reactFlowInstance?.fitView({ padding: 0.24, duration: 600 });
      }, 80);
    } catch (error) {
      console.error(error);
      setLastError("Unable to generate a mind map. Using cached demo data.");
    } finally {
      setIsGenerating(false);
    }
  }, [notesText, reactFlowInstance]);

  const handleVerify = useCallback(async () => {
    if (flowNodes.length === 0) return;
    setIsVerifying(true);
    setStatusMessage("Cross-checking concepts against trusted medical sources…");
    setLastError(null);

    try {
      const response = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodes: flowNodes.map((node) => node.data) }),
      });

      if (!response.ok) {
        throw new Error("Verification failed");
      }

      const {
        nodes,
        citations: verifiedCitations,
      } = (await response.json()) as { nodes: MindMapNodeData[]; citations: Citation[] };
      setFlowNodes((current) =>
        current.map((node) => {
          const updated = nodes.find((entry) => entry.id === node.id);
          return updated ? { ...node, data: updated } : node;
        }),
      );
      setCitations(verifiedCitations);
      setStatusMessage("Verification complete. Nodes highlighted in red need attention.");
    } catch (error) {
      console.error(error);
      setLastError("Verification encountered an issue. Try again shortly.");
    } finally {
      setIsVerifying(false);
    }
  }, [flowNodes]);

  const handleAutoCorrect = useCallback(async () => {
    if (!selectedNode) {
      setLastError("Select a node to auto-correct.");
      return;
    }

    setStatusMessage(`Auto-correcting ${selectedNode.data.title}…`);
    setLastError(null);

    try {
      const response = await fetch("/api/autocorrect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          node: selectedNode.data,
          globalCitations: citations,
          notes: notesText.slice(0, 8_000),
        }),
      });

      if (!response.ok) {
        throw new Error("Auto-correct failed");
      }

      const { node: correctedNode, citations: correctedCitations } =
        (await response.json()) as { node: MindMapNodeData; citations: Citation[] };

      setFlowNodes((current) =>
        current.map((node) =>
          node.id === correctedNode.id ? { ...node, data: correctedNode } : node,
        ),
      );
      setCitations((current) => {
        const merged = [...current, ...correctedCitations];
        const unique = new Map(merged.map((item) => [item.url, item]));
        return [...unique.values()];
      });
      setStatusMessage("Node corrected with updated citations.");
    } catch (error) {
      console.error(error);
      setLastError("Auto-correction failed. Please review the node manually.");
    }
  }, [selectedNode, citations, notesText]);

  const handleNodeDataChange = useCallback(
    (id: string, partial: Partial<MindMapNodeData>) => {
      setFlowNodes((current) =>
        current.map((node) =>
          node.id === id
            ? {
                ...node,
                data: {
                  ...node.data,
                  ...partial,
                  status: partial.status ?? "pending",
                },
              }
            : node,
        ),
      );
    },
    [],
  );

  const handleExport = useCallback(
    async (format: "pdf" | "jpeg") => {
      if (!wrapperRef.current) return;
      setIsExporting(true);
      setStatusMessage(`Exporting mind map as ${format.toUpperCase()}…`);
      setLastError(null);

      try {
        const node = wrapperRef.current.querySelector(".react-flow__viewport") as HTMLElement;
        const rect = node?.getBoundingClientRect() ?? wrapperRef.current.getBoundingClientRect();
        const width = rect.width || wrapperRef.current.clientWidth;
        const height = rect.height || wrapperRef.current.clientHeight;

        const toImage = format === "jpeg" ? toJpeg : toPng;
        const dataUrl = await toImage(wrapperRef.current, {
          backgroundColor: "#0f172a",
          quality: 0.95,
          style: {
            transform: "scale(1)",
          },
        });

        if (format === "pdf") {
          const pdf = new jsPDF({
            orientation: width > height ? "landscape" : "portrait",
            unit: "px",
            format: [width, height],
          });
          pdf.addImage(dataUrl, "PNG", 0, 0, width, height);
          pdf.save("medmind-map.pdf");
        } else {
          downloadBlob(dataUrl, "medmind-map.jpeg");
        }
        setStatusMessage("Export complete.");
      } catch (error) {
        console.error(error);
        setLastError("Failed to export diagram. Try again.");
      } finally {
        setIsExporting(false);
      }
    },
    [],
  );

  const addNode = useCallback(() => {
    const newId = `node-${Date.now().toString(36)}`;
    const newNodeData: MindMapNodeData = {
      id: newId,
      title: "New Concept",
      summary: "Add details about this concept.",
      category: "Custom",
      status: "pending",
      citations: [],
    };

    setFlowNodes((current) => [
      ...current,
      {
        id: newId,
        type: "concept",
        position: { x: Math.random() * 200, y: Math.random() * 200 },
        data: newNodeData,
      },
    ]);
    setSelectedNodeId(newId);
    setStatusMessage("New node added.");
  }, []);

  const removeSelectedNode = useCallback(() => {
    if (!selectedNodeId) return;
    setFlowNodes((current) => current.filter((node) => node.id !== selectedNodeId));
    setFlowEdges((current) =>
      current.filter((edge) => edge.source !== selectedNodeId && edge.target !== selectedNodeId),
    );
    setSelectedNodeId(null);
    setStatusMessage("Node removed from mind map.");
  }, [selectedNodeId]);

  return (
    <div
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(320px, 380px) 1fr",
        gap: 24,
        padding: "32px clamp(22px, 3vw, 44px)",
        minHeight: "100vh",
      }}
    >
      <div
        style={{
          background: "rgba(15, 23, 42, 0.65)",
          borderRadius: 28,
          border: "1px solid rgba(148,163,184,0.15)",
          backdropFilter: "blur(18px)",
          padding: 28,
          display: "flex",
          flexDirection: "column",
          gap: 24,
        }}
      >
        <header style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <span
            style={{
              fontSize: 13,
              letterSpacing: 5,
              textTransform: "uppercase",
              color: "rgba(148, 163, 184, 0.85)",
            }}
          >
            MedMind Studio
          </span>
          <h1 style={{ fontSize: 28, fontWeight: 600, lineHeight: 1.25 }}>
            Transform medical notes into citation-backed mind maps.
          </h1>
          <p style={{ fontSize: 14, color: "rgba(203,213,225,0.85)", lineHeight: 1.6 }}>
            Upload your lecture or rotation notes, generate a mind map in seconds, verify accuracy
            against trusted sources, and export polished diagrams to share or revise.
          </p>
        </header>

        <section
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 14,
            padding: 18,
            borderRadius: 18,
            background: "rgba(15, 23, 42, 0.35)",
            border: "1px solid rgba(148,163,184,0.12)",
          }}
        >
          <label
            htmlFor="notes-upload"
            style={{
              fontWeight: 600,
              fontSize: 14,
              color: "rgba(226,232,240,0.9)",
            }}
          >
            Upload notes (PDF)
          </label>
          <input
            ref={inputRef}
            id="notes-upload"
            type="file"
            accept=".pdf"
            onChange={handleUpload}
            disabled={isParsing || isGenerating}
            style={{
              padding: "10px 14px",
              borderRadius: 12,
              border: "1px dashed rgba(148,163,184,0.35)",
              background: "rgba(15,23,42,0.2)",
              color: "rgba(226,232,240,0.85)",
            }}
          />
          <button
            type="button"
            onClick={loadMindMap}
            disabled={isParsing || isGenerating || !notesText}
            style={{
              marginTop: 4,
              padding: "10px 16px",
              borderRadius: 12,
              border: "none",
              background:
                "linear-gradient(135deg, rgba(14,165,233,0.85) 0%, rgba(56,189,248,0.85) 100%)",
              color: "#0f172a",
              fontWeight: 600,
              cursor: isParsing || isGenerating || !notesText ? "not-allowed" : "pointer",
              opacity: isParsing || isGenerating || !notesText ? 0.6 : 1,
            }}
          >
            {isGenerating ? "Generating…" : "Generate mind map"}
          </button>
          <div
            style={{
              fontSize: 12,
              color: "rgba(148,163,184,0.8)",
              lineHeight: 1.5,
            }}
          >
            {notesText
              ? `Parsed ${notesText.length.toLocaleString()} characters of notes.`
              : "Supports up to ~50 pages of typed lecture notes."}
          </div>
        </section>

        <section
          style={{
            display: "grid",
            gap: 12,
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
          }}
        >
          <button
            type="button"
            onClick={handleVerify}
            disabled={isVerifying || flowNodes.length === 0}
            style={{
              padding: "12px 16px",
              borderRadius: 14,
              border: "1px solid rgba(56,189,248,0.35)",
              background: "rgba(14,165,233,0.1)",
              color: "#bae6fd",
              fontWeight: 600,
              cursor: isVerifying || flowNodes.length === 0 ? "not-allowed" : "pointer",
              opacity: isVerifying || flowNodes.length === 0 ? 0.6 : 1,
            }}
          >
            {isVerifying ? "Verifying…" : "Verify accuracy"}
          </button>
          <button
            type="button"
            onClick={() => loadMindMap()}
            disabled={isGenerating || flowNodes.length === 0}
            style={{
              padding: "12px 16px",
              borderRadius: 14,
              border: "1px solid rgba(148,163,184,0.25)",
              background: "rgba(148,163,184,0.1)",
              color: "rgba(226,232,240,0.9)",
              fontWeight: 600,
              cursor: isGenerating || flowNodes.length === 0 ? "not-allowed" : "pointer",
              opacity: isGenerating || flowNodes.length === 0 ? 0.6 : 1,
            }}
          >
            Regenerate map
          </button>
          <button
            type="button"
            onClick={addNode}
            disabled={flowNodes.length === 0}
            style={{
              padding: "12px 16px",
              borderRadius: 14,
              border: "1px solid rgba(34,197,94,0.35)",
              background: "rgba(34,197,94,0.1)",
              color: "rgba(134,239,172,0.95)",
              fontWeight: 600,
              cursor: flowNodes.length === 0 ? "not-allowed" : "pointer",
              opacity: flowNodes.length === 0 ? 0.5 : 1,
            }}
          >
            Add node
          </button>
          <button
            type="button"
            onClick={() => handleExport("pdf")}
            disabled={isExporting || flowNodes.length === 0}
            style={{
              padding: "12px 16px",
              borderRadius: 14,
              border: "1px solid rgba(148,163,184,0.25)",
              background: "rgba(15,23,42,0.25)",
              color: "rgba(226,232,240,0.9)",
              fontWeight: 600,
              cursor: isExporting || flowNodes.length === 0 ? "not-allowed" : "pointer",
              opacity: isExporting || flowNodes.length === 0 ? 0.6 : 1,
            }}
          >
            {isExporting ? "Exporting…" : "Export PDF"}
          </button>
          <button
            type="button"
            onClick={() => handleExport("jpeg")}
            disabled={isExporting || flowNodes.length === 0}
            style={{
              padding: "12px 16px",
              borderRadius: 14,
              border: "1px solid rgba(148,163,184,0.25)",
              background: "rgba(15,23,42,0.15)",
              color: "rgba(226,232,240,0.9)",
              fontWeight: 600,
              cursor: isExporting || flowNodes.length === 0 ? "not-allowed" : "pointer",
              opacity: isExporting || flowNodes.length === 0 ? 0.6 : 1,
            }}
          >
            Export JPEG
          </button>
        </section>

        <section
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 10,
            padding: 18,
            borderRadius: 18,
            background: "rgba(14,116,144,0.08)",
            border: "1px solid rgba(56,189,248,0.2)",
          }}
        >
          <h2 style={{ fontSize: 16, fontWeight: 600 }}>Citations</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 180, overflowY: "auto" }}>
            {citations.length === 0 && (
              <span style={{ fontSize: 13, color: "rgba(148,163,184,0.8)" }}>
                Citations appear here after verification or AI generation.
              </span>
            )}
            {citations.map((citation) => (
              <a
                key={citation.id}
                href={citation.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  padding: "8px 10px",
                  borderRadius: 12,
                  border: "1px solid rgba(148,163,184,0.15)",
                  background: "rgba(15,23,42,0.3)",
                  color: "rgba(190,225,255,0.9)",
                }}
              >
                {formatCitation(citation)}
              </a>
            ))}
          </div>
        </section>

        <section
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 16,
            padding: 18,
            borderRadius: 18,
            background: "rgba(15,23,42,0.25)",
            border: "1px solid rgba(148,163,184,0.15)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <h2 style={{ fontSize: 16, fontWeight: 600 }}>Node details</h2>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                onClick={handleAutoCorrect}
                disabled={!selectedNode || selectedNode.data.status === "verified"}
                style={{
                  padding: "6px 14px",
                  borderRadius: 10,
                  border: "1px solid rgba(248,113,113,0.35)",
                  background: "rgba(248,113,113,0.08)",
                  color: "rgba(250,204,204,0.9)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor:
                    !selectedNode || selectedNode.data.status === "verified"
                      ? "not-allowed"
                      : "pointer",
                  opacity:
                    !selectedNode || selectedNode.data.status === "verified"
                      ? 0.4
                      : 1,
                }}
              >
                Auto-correct
              </button>
              <button
                type="button"
                onClick={removeSelectedNode}
                disabled={!selectedNode}
                style={{
                  padding: "6px 14px",
                  borderRadius: 10,
                  border: "1px solid rgba(148,163,184,0.25)",
                  background: "rgba(15,23,42,0.25)",
                  color: "rgba(226,232,240,0.7)",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: !selectedNode ? "not-allowed" : "pointer",
                  opacity: !selectedNode ? 0.4 : 1,
                }}
              >
                Delete node
              </button>
            </div>
          </div>
          {selectedNode ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <label style={{ fontSize: 12, color: "rgba(148,163,184,0.8)" }} htmlFor="node-title">
                Title
              </label>
              <input
                id="node-title"
                value={selectedNode.data.title}
                onChange={(event) =>
                  handleNodeDataChange(selectedNode.id, { title: event.target.value })
                }
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid rgba(148,163,184,0.35)",
                  background: "rgba(15,23,42,0.35)",
                  color: "rgba(226,232,240,0.95)",
                  fontSize: 14,
                }}
              />
              <label style={{ fontSize: 12, color: "rgba(148,163,184,0.8)" }} htmlFor="node-category">
                Category
              </label>
              <input
                id="node-category"
                value={selectedNode.data.category ?? ""}
                onChange={(event) =>
                  handleNodeDataChange(selectedNode.id, { category: event.target.value })
                }
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  border: "1px solid rgba(148,163,184,0.35)",
                  background: "rgba(15,23,42,0.35)",
                  color: "rgba(226,232,240,0.95)",
                  fontSize: 14,
                }}
              />
              <label style={{ fontSize: 12, color: "rgba(148,163,184,0.8)" }} htmlFor="node-summary">
                Summary
              </label>
              <textarea
                id="node-summary"
                value={selectedNode.data.summary}
                onChange={(event) =>
                  handleNodeDataChange(selectedNode.id, { summary: event.target.value })
                }
                rows={5}
                style={{
                  padding: "12px",
                  borderRadius: 12,
                  border: "1px solid rgba(148,163,184,0.35)",
                  background: "rgba(15,23,42,0.4)",
                  color: "rgba(226,232,240,0.95)",
                  fontSize: 14,
                  lineHeight: 1.6,
                }}
              />
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span style={{ fontSize: 12, color: "rgba(148,163,184,0.8)" }}>Node citations</span>
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {selectedNode.data.citations.length === 0 && (
                    <span style={{ fontSize: 12, color: "rgba(148,163,184,0.6)" }}>
                      No citations yet. Run verification or add manually.
                    </span>
                  )}
                  {selectedNode.data.citations.map((citation) => (
                    <a
                      key={`${selectedNode.id}-${citation.id}`}
                      href={citation.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        padding: "6px 10px",
                        borderRadius: 10,
                        border: "1px solid rgba(148,163,184,0.2)",
                        background: "rgba(15,23,42,0.25)",
                        fontSize: 12,
                        color: "rgba(190,225,255,0.9)",
                      }}
                    >
                      {formatCitation(citation)}
                    </a>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <span style={{ fontSize: 13, color: "rgba(148,163,184,0.75)" }}>
              Select a node to edit its title, summary, category, or run auto-correction.
            </span>
          )}
        </section>

        <section
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            padding: 16,
            borderRadius: 16,
            background: "rgba(15,23,42,0.2)",
            border: "1px solid rgba(148,163,184,0.12)",
            fontSize: 12,
            color: "rgba(148,163,184,0.8)",
          }}
        >
          {statusMessage && <span>{statusMessage}</span>}
          {lastError && <span style={{ color: "rgba(248,113,113,0.9)" }}>{lastError}</span>}
        </section>
      </div>

      <div
        style={{
          position: "relative",
          borderRadius: 32,
          overflow: "hidden",
          border: "1px solid rgba(148,163,184,0.2)",
          background: "rgba(15,23,42,0.55)",
        }}
      >
        <div ref={wrapperRef} style={{ width: "100%", height: "100%" }}>
          <ReactFlow
            fitView
            nodes={flowNodes}
            edges={flowEdges}
            onInit={setReactFlowInstance}
            onNodesChange={handleNodesChange}
            onEdgesChange={handleEdgesChange}
            onConnect={handleConnect}
            onNodeClick={(_, node) => setSelectedNodeId(node.id)}
            nodeTypes={nodeTypes}
            nodesDraggable
            nodesConnectable
            panOnDrag
            minZoom={0.2}
            maxZoom={1.5}
            style={{ width: "100%", height: "100%", minHeight: "86vh" }}
          >
            <Background color="rgba(148,163,184,0.25)" gap={24} />
            <Controls
              style={{
                background: "rgba(15,23,42,0.7)",
                color: "#e2e8f0",
                border: "1px solid rgba(148,163,184,0.3)",
                borderRadius: 12,
                overflow: "hidden",
              }}
            />
            <MiniMap
              nodeColor={(node) => {
                switch (node.data.status) {
                  case "verified":
                    return "#4ade80";
                  case "needs_review":
                    return "#f87171";
                  default:
                    return "#38bdf8";
                }
              }}
              pannable
              zoomable
              maskColor="rgba(8, 47, 73, 0.7)"
              style={{
                background: "rgba(15,23,42,0.65)",
                borderRadius: 16,
                border: "1px solid rgba(148,163,184,0.2)",
              }}
            />
          </ReactFlow>
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <ReactFlowProvider>
      <MindMapContent />
    </ReactFlowProvider>
  );
}

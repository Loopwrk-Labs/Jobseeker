/**
 * Spatial Architecture: data model of the agent graph (shared by the server and, as JSON, by
 * public/spatial/app.js). Everything here is rendered and simulated locally in the browser; only
 * an explicit „Run“ on one node sends that node's instructions and its incoming edges to an LLM.
 */

/** Where a node's definition lives in Jobseeker (the integration points with the Markdown rules). */
export type SourceRef =
  | { kind: 'setting'; key: string }                 // app_settings key (criteria, criteria_<group>, profile, lessons)
  | { kind: 'procedure'; section: string }           // a „# …“ section of Postupak (app_settings 'procedure')
  | { kind: 'agent'; which: 'mali' | 'veliki' }      // AGENT_PROMPTS in src/modules/mcp/setup.ts
  | { kind: 'tool'; name: string }                   // MCP tool in src/modules/mcp/routes.ts / mail.ts
  | { kind: 'table'; name: string };                 // D1 table

export type NodeGroup = 'agent' | 'tool' | 'rules' | 'data' | 'external';
export type RunStatus = 'idle' | 'queued' | 'running' | 'done' | 'error';

export interface AgentConfig {
  model?: string;            // e.g. „Sonnet 5.5“, „podrazumevani“
  schedule?: string;         // human readable
  where?: string;            // cloud, MacBook (built-in browser), Worker cron…
  limits?: string;           // per-run limits from the rules
  tools?: string[];          // MCP tools it calls
  [k: string]: string | string[] | undefined;
}

export interface RuntimeState {
  status: RunStatus;
  lastRunAt?: string | null; // UTC „YYYY-MM-DD HH:MM:SS“
  metric?: string;           // one live number, e.g. „6 za pregled“
  note?: string;
}

export interface AgentNode {
  id: string;
  label: string;
  role: string;              // one line: what it does
  group: NodeGroup;
  sourceRef: SourceRef[];
  config: AgentConfig;
  runtimeState: RuntimeState;
  /** The node's instructions (Markdown), loaded from sourceRef. Sent to the LLM only on an explicit Run. */
  instructions: string;
}

export type TransformMode = 'passthrough' | 'filter' | 'enrich' | 'generate' | 'persist';

export interface DataEdge {
  id: string;
  source: string;            // AgentNode.id
  target: string;            // AgentNode.id
  payloadType: string;       // e.g. „JobCandidate[]“, „EmailEvent“
  transformMode: TransformMode;
  active: boolean;
  lastPayloadSummary: string;
}

export interface SpatialGraph {
  generatedAt: string;
  nodes: AgentNode[];
  edges: DataEdge[];
}

/** Body of POST /how/spatial/run: exactly the selective context, nothing else. */
export interface RunRequest {
  nodeId: string;
  prompt: string;            // what the user asks this node to do
  instructions: string;      // the node's (possibly locally edited) instructions
  inputs: { edgeId: string; from: string; payloadType: string; summary: string }[];
}
export interface RunResponse { ok: boolean; output?: string; error?: string; tokensIn?: number; model?: string }

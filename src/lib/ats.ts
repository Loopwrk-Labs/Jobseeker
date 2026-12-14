// ATS-style keyword match between a job ad and a CV. No AI call: a curated
// dictionary of terms (with synonyms) is looked up in the ad, and each term the
// ad asks for is checked in the CV. When the agent has stored the ad's key
// requirements in jobs.ats_keywords, those are used instead of the dictionary.

type Term = [label: string, variants: string[]];

const DICT: Term[] = [
  // delivery & project management
  ['Project management', ['project management', 'project manager', 'managing projects']],
  ['Program management', ['program management', 'programme management', 'program manager']],
  ['Delivery management', ['delivery management', 'delivery manager', 'delivery lead', 'service delivery']],
  ['Implementation', ['implementation', 'implementations', 'implementing', 'deployment', 'deployments', 'rollout', 'rollouts', 'go-live', 'go live']],
  ['Customer onboarding', ['onboarding']],
  ['Professional services', ['professional services']],
  ['PMO', ['pmo', 'project management office']],
  ['Agile', ['agile']],
  ['Scrum', ['scrum', 'sprint', 'sprints']],
  ['Kanban', ['kanban']],
  ['Waterfall', ['waterfall']],
  ['Roadmap', ['roadmap', 'roadmaps']],
  ['Scope management', ['scope', 'scoping']],
  ['Risk management', ['risk management', 'risks', 'mitigation']],
  ['Budget management', ['budget', 'budgets', 'budgeting', 'p&l']],
  ['Resource planning', ['resource planning', 'capacity planning', 'resourcing']],
  ['Change management', ['change management']],
  ['Process improvement', ['process improvement', 'process optimization', 'process optimisation', 'continuous improvement', 'streamline']],
  ['SOPs / playbooks', ['sop', 'sops', 'playbook', 'playbooks', 'standard operating procedures', 'runbook']],
  ['Requirements gathering', ['requirements gathering', 'requirement gathering', 'business requirements', 'user stories', 'acceptance criteria', 'discovery']],
  ['Business analysis', ['business analysis', 'business analyst']],
  ['Product ownership', ['product owner', 'product ownership', 'backlog']],
  ['Technical project management', ['technical project', 'tpm', 'technical program']],
  ['Integrations / APIs', ['api', 'apis', 'integration', 'integrations', 'webhook', 'webhooks']],
  ['Data migration', ['data migration', 'migration', 'migrations']],
  ['UAT / testing', ['uat', 'user acceptance', 'testing', 'qa']],
  ['Go-to-market', ['go-to-market', 'gtm', 'launch']],
  // leadership & people
  ['Team leadership', ['team lead', 'leading teams', 'led teams', 'people management', 'managing a team', 'line management', 'direct reports', 'leadership']],
  ['Hiring / team scaling', ['hiring', 'recruiting', 'team scaling', 'scale the team', 'scaling teams', 'built a team', 'build a team']],
  ['Coaching / mentoring', ['coaching', 'mentoring', 'mentor']],
  ['Stakeholder management', ['stakeholder', 'stakeholders']],
  ['Cross-functional collaboration', ['cross-functional', 'cross functional']],
  ['Executive communication', ['c-level', 'c-suite', 'leadership team', 'executive stakeholders', 'senior leadership']],
  ['Client management', ['client management', 'account management', 'client relationships', 'customer relationships', 'client-facing', 'customer-facing']],
  ['Vendor management', ['vendor', 'vendors', 'third-party', 'vendor management']],
  ['Negotiation', ['negotiation', 'negotiate']],
  ['Escalation management', ['escalation', 'escalations']],
  ['Remote / distributed teams', ['remote team', 'distributed team', 'global team', 'global teams', 'across time zones']],
  // customer & metrics
  ['Customer success', ['customer success', 'customer experience', 'cx']],
  ['NPS / CSAT', ['nps', 'tnps', 'csat', 'customer satisfaction']],
  ['SLA management', ['sla', 'slas', 'service level']],
  ['KPIs / OKRs', ['kpi', 'kpis', 'okr', 'okrs', 'metrics']],
  ['Reporting / dashboards', ['reporting', 'dashboard', 'dashboards']],
  ['Data-driven decisions', ['data-driven', 'data driven', 'analytics']],
  ['Forecasting', ['forecast', 'forecasting']],
  ['Time to value', ['time to value', 'time-to-value', 'implementation time']],
  // domains
  ['SaaS', ['saas', 'software as a service', 'cloud software']],
  ['B2B', ['b2b']],
  ['Enterprise clients', ['enterprise']],
  ['Hospitality', ['hospitality', 'restaurant', 'restaurants', 'hotel', 'hotels']],
  ['POS', ['pos', 'point of sale', 'point-of-sale']],
  ['Payments', ['payments', 'payment', 'acquiring']],
  ['Fintech', ['fintech', 'financial services', 'banking']],
  ['Loyalty', ['loyalty']],
  ['Online ordering', ['online ordering', 'e-commerce', 'ecommerce']],
  ['Startup / scale-up', ['startup', 'start-up', 'scale-up', 'scaleup', 'high-growth', 'fast-paced']],
  // tools
  ['Jira', ['jira']],
  ['Confluence', ['confluence']],
  ['Asana', ['asana']],
  ['ClickUp', ['clickup']],
  ['Monday.com', ['monday.com']],
  ['Smartsheet', ['smartsheet']],
  ['Trello', ['trello']],
  ['Notion', ['notion']],
  ['MS Project', ['ms project', 'microsoft project']],
  ['Salesforce', ['salesforce']],
  ['HubSpot', ['hubspot']],
  ['Zendesk', ['zendesk']],
  ['ServiceNow', ['servicenow']],
  ['GoHighLevel', ['gohighlevel', 'go high level', 'ghl']],
  ['Google Workspace', ['google workspace', 'google sheets', 'google drive', 'g suite']],
  ['Excel', ['excel', 'spreadsheets', 'spreadsheet']],
  ['SQL', ['sql']],
  ['Power BI / Tableau', ['power bi', 'tableau', 'looker']],
  ['Quickbase', ['quickbase', 'quick base']],
  ['Low-code / no-code', ['low-code', 'low code', 'no-code', 'no code']],
  ['Airtable', ['airtable']],
  ['Power Apps', ['power apps', 'powerapps', 'power platform']],
  ['Zapier / Make / n8n', ['zapier', 'make.com', 'n8n', 'workato']],
  ['Workflow automation', ['automation', 'automate', 'automated', 'workflow', 'workflows']],
  // AI
  ['AI / LLMs', ['ai', 'artificial intelligence', 'llm', 'llms', 'genai', 'generative ai', 'chatgpt', 'claude', 'openai']],
  ['AI agents', ['ai agent', 'ai agents', 'agentic', 'ai employees']],
  ['AI transformation', ['ai transformation', 'ai adoption', 'ai enablement', 'digital transformation']],
  ['Prompt engineering', ['prompt', 'prompts', 'prompt engineering']],
  // certifications & misc
  ['PMP', ['pmp']],
  ['PRINCE2', ['prince2']],
  ['ITIL', ['itil']],
  ['Certified Scrum Master', ['csm', 'scrum master', 'psm']],
  ['English (fluent)', ['english', 'fluent']],
  ['Pre-sales', ['pre-sales', 'presales', 'solution design', 'solutions consulting']],
  ['Contract / B2B', ['contractor', 'b2b contract', 'freelance']],
];

const LABEL_INDEX = new Map(DICT.map(([l, v]) => [norm(l), v] as const));

export function norm(s: string): string {
  return ` ${s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9.&+#-]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
}

function has(text: string, variant: string): boolean {
  const v = norm(variant).trim();
  if (!v) return false;
  // word-bounded, allowing a trailing plural "s"
  return text.includes(` ${v} `) || text.includes(` ${v}s `) || text.includes(` ${v}. `) || text.includes(` ${v}, `);
}

export interface AtsResult {
  score: number;          // 0–100
  matched: string[];
  missing: string[];
  mode: 'agent' | 'dictionary';
}

/** Returns null when there is nothing to compare (no ad text and no agent keywords, or no CV text). */
export function atsScan(adText: string | null, cvText: string | null, agentKeywords: string | null): AtsResult | null {
  if (!cvText?.trim()) return null;
  const cv = norm(cvText);
  let required: Term[];
  let mode: AtsResult['mode'];
  const kw = (agentKeywords ?? '').split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  if (kw.length) {
    mode = 'agent';
    required = kw.slice(0, 40).map((k) => {
      const syn = LABEL_INDEX.get(norm(k));
      return [k, syn ? [k, ...syn] : [k]] as Term;
    });
  } else {
    if (!adText?.trim()) return null;
    mode = 'dictionary';
    const ad = norm(adText);
    required = DICT.filter(([, vs]) => vs.some((v) => has(ad, v)));
    if (!required.length) return null;
  }
  const matched: string[] = [];
  const missing: string[] = [];
  const STOP = new Set(['and', 'the', 'for', 'with', 'of', 'in', 'to', 'or', 'a', 'an', 'on', 'experience', 'skills', 'knowledge', 'strong', 'proven', 'ability', 'years']);
  // An agent keyword with no exact hit still counts when every meaningful word of it is in the CV.
  const loose = (k: string) => {
    const words = norm(k).trim().split(' ').filter((w) => w.length > 2 && !STOP.has(w));
    return words.length > 1 && words.every((w) => has(cv, w));
  };
  for (const [label, vs] of required) {
    const ok = vs.some((v) => has(cv, v)) || (mode === 'agent' && loose(label));
    (ok ? matched : missing).push(label);
  }
  const score = Math.round((matched.length / required.length) * 100);
  return { score, matched, missing, mode };
}

/** True when a requirement's term (or its dictionary synonyms, or all its meaningful words) is in an already norm()-ed text. */
export function termHit(normText: string, term: string): boolean {
  const t = term.trim();
  if (!t) return false;
  const syn = LABEL_INDEX.get(norm(t));
  if ([t, ...(syn ?? [])].some((v) => has(normText, v))) return true;
  const STOPW = new Set(['and', 'the', 'for', 'with', 'of', 'in', 'to', 'or', 'a', 'an', 'on', 'experience', 'skills', 'knowledge', 'strong', 'proven', 'ability', 'years', 'using', 'tools']);
  const words = norm(t).trim().split(' ').filter((w) => w.length > 2 && !STOPW.has(w));
  return words.length > 1 && words.every((w) => has(normText, w));
}

export function atsTone(score: number): 'good' | 'warn' | 'bad' {
  return score >= 75 ? 'good' : score >= 50 ? 'warn' : 'bad';
}

/** The label plus its dictionary synonyms, for highlighting a matched term in the ad text. */
export function variantsFor(label: string): string[] {
  return [label, ...(LABEL_INDEX.get(norm(label)) ?? [])];
}

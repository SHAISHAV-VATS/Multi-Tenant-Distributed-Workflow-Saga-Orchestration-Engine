export function validateGraph(nodes = [], edges = []) {
  const errors = [];
  if (!Array.isArray(nodes) || !Array.isArray(edges)) {
    return { valid: false, errors: ['Nodes and edges must both be arrays.'] };
  }
  if (nodes.some((node) => !node || typeof node.id !== 'string' || !node.id.trim())) {
    errors.push('Every node must have a non-empty string ID.');
  }
  const ids = new Set(nodes.filter(Boolean).map((node) => node.id));
  if (!nodes.length) errors.push('Add at least one task node.');
  for (const node of nodes) {
    const data = node?.data || {};
    if (['http-request', 'webhook'].includes(data.action) && !/^https:\/\//i.test(String(data.requestUrl || ''))) errors.push(`Node ${node.id}: external actions require an HTTPS request URL.`);
    if (data.compensation === 'http' && !/^https:\/\//i.test(String(data.compensationUrl || ''))) errors.push(`Node ${node.id}: HTTP compensation requires an HTTPS compensation URL.`);
  }
  if (new Set(nodes.filter(Boolean).map((node) => node.id)).size !== nodes.length) errors.push('Node IDs must be unique.');
  edges.forEach((edge) => {
    if (!edge || typeof edge.source !== 'string' || typeof edge.target !== 'string') {
      errors.push('Every connection must have source and target node IDs.');
      return;
    }
    if (!ids.has(edge.source) || !ids.has(edge.target)) errors.push(`Connection ${edge.source} → ${edge.target} references a missing node.`);
    if (edge.source === edge.target) errors.push('A task cannot connect to itself.');
  });
  for (const node of nodes.filter(n => n?.data?.action === 'condition')) {
    const branches = edges.filter(e => e?.source === node.id).map(e => String(e.sourceHandle || e.label || '').toLowerCase());
    if (!branches.some(x => ['true','yes','pass','1'].includes(x)) || !branches.some(x => ['false','no','fail','0'].includes(x))) errors.push(`Condition node ${node.id} must have one TRUE edge and one FALSE edge.`);
  }
  const incoming = new Map(nodes.map((n) => [n.id, 0]));
  const outgoing = new Map(nodes.map((n) => [n.id, []]));
  edges.forEach((e) => { if (e && incoming.has(e.target) && outgoing.has(e.source)) { incoming.set(e.target, incoming.get(e.target) + 1); outgoing.get(e.source).push(e.target); } });
  const queue = nodes.filter((n) => incoming.get(n.id) === 0).map((n) => n.id);
  let visited = 0;
  while (queue.length) {
    const id = queue.shift(); visited++;
    for (const target of outgoing.get(id) || []) {
      incoming.set(target, incoming.get(target) - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }
  if (visited !== nodes.length) errors.push('Loop detected: workflow must be a directed acyclic graph (DAG).');
  return { valid: errors.length === 0, errors };
}

export function topologicalOrder(nodes = [], edges = []) {
  const incoming = new Map(nodes.map((n) => [n.id, 0]));
  const outgoing = new Map(nodes.map((n) => [n.id, []]));
  edges.forEach((e) => { if (incoming.has(e.target) && outgoing.has(e.source)) { incoming.set(e.target, incoming.get(e.target) + 1); outgoing.get(e.source).push(e.target); } });
  const queue = nodes.filter((n) => incoming.get(n.id) === 0).map((n) => n.id);
  const result = [];
  while (queue.length) {
    const id = queue.shift(); result.push(nodes.find((n) => n.id === id));
    for (const target of outgoing.get(id) || []) { incoming.set(target, incoming.get(target) - 1); if (incoming.get(target) === 0) queue.push(target); }
  }
  return result;
}

export function getContextPath(obj, path) { return String(path || '').split('.').filter(Boolean).reduce((v, k) => v == null ? undefined : v[k], obj); }
export function compareCondition(actual, op, expected) {
  switch (op) {
    case 'equals': return actual === expected;
    case 'not-equals': return actual !== expected;
    case 'greater-than': return Number(actual) > Number(expected);
    case 'less-than': return Number(actual) < Number(expected);
    case 'contains': return Array.isArray(actual) ? actual.includes(expected) : String(actual ?? '').includes(String(expected));
    case 'exists': return actual !== undefined && actual !== null;
    default: return Boolean(actual);
  }
}

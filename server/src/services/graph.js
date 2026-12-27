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
  if (new Set(nodes.filter(Boolean).map((node) => node.id)).size !== nodes.length) errors.push('Node IDs must be unique.');
  edges.forEach((edge) => {
    if (!edge || typeof edge.source !== 'string' || typeof edge.target !== 'string') {
      errors.push('Every connection must have source and target node IDs.');
      return;
    }
    if (!ids.has(edge.source) || !ids.has(edge.target)) errors.push(`Connection ${edge.source} → ${edge.target} references a missing node.`);
    if (edge.source === edge.target) errors.push('A task cannot connect to itself.');
  });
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

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ReactFlow, { addEdge, Background, Controls, MiniMap, useEdgesState, useNodesState } from 'reactflow';
import 'reactflow/dist/style.css';
import axios from 'axios';
import { io } from 'socket.io-client';
import { Activity, AlertTriangle, CheckCircle2, CirclePlay, GitBranch, Layers3, Plus, Save, Settings2, Workflow, Zap } from 'lucide-react';
import './style.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const defaultNodes = [
  { id: 'start-1', type: 'input', position: { x: 80, y: 160 }, data: { label: 'Receive request', action: 'log', message: 'Request received', retries: 1, compensation: 'none' } },
  { id: 'task-2', type: 'default', position: { x: 340, y: 160 }, data: { label: 'Process order', action: 'transform', message: 'Order processed', retries: 2, compensation: 'log' } },
  { id: 'task-3', type: 'default', position: { x: 600, y: 160 }, data: { label: 'Send notification', action: 'log', message: 'Notification sent', retries: 2, compensation: 'log' } }
];
const defaultEdges = [{ id: 'e-start-task', source: 'start-1', target: 'task-2', animated: true }, { id: 'e-task-end', source: 'task-2', target: 'task-3', animated: true }];

function App() {
  const [tenant, setTenant] = useState(localStorage.getItem('tenant') || 'demo-company');
  const [apiKey, setApiKey] = useState(localStorage.getItem('apiKey') || 'dev_tenant_key_change_me');
  const [name, setName] = useState('Order processing workflow');
  const [workflowId, setWorkflowId] = useState('');
  const [workflows, setWorkflows] = useState([]);
  const [nodes, setNodes, onNodesChange] = useNodesState(defaultNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(defaultEdges);
  const [selected, setSelected] = useState(null);
  const [logs, setLogs] = useState([]);
  const [runs, setRuns] = useState([]);
  const [dlq, setDlq] = useState([]);
  const [tab, setTab] = useState('canvas');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [stats, setStats] = useState({ workflowCount: 0, dlqCount: 0, runCounts: {} });

  const api = useMemo(() => axios.create({ baseURL: API, headers: { 'x-api-key': apiKey, 'x-tenant-id': tenant } }), [apiKey, tenant]);
  const selectedNode = nodes.find((n) => n.id === selected);
  const validation = useMemo(() => {
    const ids = new Set(nodes.map((n) => n.id));
    const errs = [];
    if (!nodes.length) errs.push('Add at least one task node');
    edges.forEach((e) => { if (!ids.has(e.source) || !ids.has(e.target)) errs.push('Connection references a missing task'); if (e.source === e.target) errs.push('A task cannot connect to itself'); });
    const indegree = new Map(nodes.map((n) => [n.id, 0])); const out = new Map(nodes.map((n) => [n.id, []]));
    edges.forEach((e) => { if (indegree.has(e.target) && out.has(e.source)) { indegree.set(e.target, indegree.get(e.target) + 1); out.get(e.source).push(e.target); } });
    const queue = nodes.filter((n) => indegree.get(n.id) === 0).map((n) => n.id); let visited = 0;
    while (queue.length) { const id = queue.shift(); visited++; (out.get(id) || []).forEach((to) => { indegree.set(to, indegree.get(to) - 1); if (!indegree.get(to)) queue.push(to); }); }
    if (visited !== nodes.length) errs.push('Loop detected — workflow must be a DAG');
    return errs;
  }, [nodes, edges]);

  const loadAll = useCallback(async () => {
    try {
      const [w, r, d, dashboard] = await Promise.all([api.get('/api/workflows'), api.get('/api/runs'), api.get('/api/dlq'), api.get('/api/dashboard')]);
      setWorkflows(w.data); setRuns(r.data); setDlq(d.data); setStats(dashboard.data);
    } catch (e) { setMessage(e.response?.data?.message || 'Could not connect to API. Check that server and MongoDB are running.'); }
  }, [api]);
  useEffect(() => { localStorage.setItem('tenant', tenant); localStorage.setItem('apiKey', apiKey); loadAll(); }, [tenant, apiKey, loadAll]);
  useEffect(() => {
    const socket = io(API, { auth: { tenantId: tenant, apiKey } });
    socket.on('run:started', (data) => addLog(`Run started: ${data.workflowName}`, 'info'));
    socket.on('run:log', (data) => addLog(`${data.nodeId}: ${data.message}`, data.level));
    socket.on('node:status', (data) => addLog(`Node ${data.nodeId} → ${data.status}`, 'info'));
    socket.on('run:finished', (data) => { addLog(`Run finished: ${data.status}${data.error ? ` — ${data.error}` : ''}`, data.status); loadAll(); });
    socket.on('connect_error', () => {});
    return () => socket.disconnect();
  }, [tenant, apiKey, loadAll]);
  const addLog = (text, level = 'info') => setLogs((prev) => [{ text, level, time: new Date().toLocaleTimeString() }, ...prev].slice(0, 100));

  const onConnect = useCallback((params) => setEdges((eds) => addEdge({ ...params, animated: true }, eds)), [setEdges]);
  const addNode = (action = 'log') => {
    const id = `task-${Date.now()}`;
    setNodes((nds) => [...nds, { id, type: 'default', position: { x: 180 + Math.random() * 400, y: 100 + Math.random() * 260 }, data: { label: action === 'wait' ? 'Wait step' : action === 'fail' ? 'Failure test' : 'New task', action, message: action === 'fail' ? 'Intentional demo failure' : 'Task completed', delayMs: 500, retries: 2, compensation: 'log' } }]);
    setSelected(id);
  };
  const updateNode = (key, value) => setNodes((nds) => nds.map((n) => n.id === selected ? { ...n, data: { ...n.data, [key]: value } } : n));
  const saveWorkflow = async () => {
    if (validation.length) { setMessage(validation.join(' • ')); return; }
    setBusy(true); setMessage('');
    try {
      const payload = { name, nodes, edges, description: 'Created in FlowSaga visual workflow editor' };
      const response = workflowId ? await api.put(`/api/workflows/${workflowId}`, payload) : await api.post('/api/workflows', payload);
      setWorkflowId(response.data._id); setMessage('Workflow saved successfully'); addLog(`Saved workflow: ${name}`, 'success'); await loadAll();
    } catch (e) { setMessage(e.response?.data?.errors?.join(' ') || e.response?.data?.message || 'Save failed'); }
    finally { setBusy(false); }
  };
  const openWorkflow = async (id) => {
    try { const { data } = await api.get(`/api/workflows/${id}`); setWorkflowId(data._id); setName(data.name); setNodes(data.nodes); setEdges(data.edges); setSelected(null); setTab('canvas'); setMessage(`Loaded ${data.name}`); }
    catch (e) { setMessage(e.response?.data?.message || 'Could not load workflow'); }
  };
  const runWorkflow = async () => {
    if (!workflowId) { setMessage('Save this workflow before running it'); return; }
    if (validation.length) { setMessage(validation.join(' • ')); return; }
    setBusy(true); setMessage('Workflow execution started'); addLog('Submitting workflow run…');
    try { const { data } = await api.post(`/api/workflows/${workflowId}/run`); addLog(`Execution ${data.status}`, data.status); await loadAll(); }
    catch (e) { setMessage(e.response?.data?.message || 'Execution failed to start'); }
    finally { setBusy(false); }
  };
  const newWorkflow = () => { setWorkflowId(''); setName('Untitled workflow'); setNodes(defaultNodes); setEdges(defaultEdges); setSelected(null); setTab('canvas'); setMessage('New workflow canvas'); };

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><Workflow size={22}/></div><div><strong>FlowSaga</strong><small>WORKFLOW ENGINE</small></div></div>
      <div className="tenant-box"><span className="overline">WORKSPACE</span><div className="tenant-name"><Layers3 size={16}/>{tenant || 'No tenant'}</div><button className="text-btn" onClick={() => { const t = prompt('Tenant ID', tenant); if (t) setTenant(t); }}>Switch tenant</button></div>
      <nav className="nav"><button className={tab === 'canvas' ? 'active' : ''} onClick={() => setTab('canvas')}><GitBranch size={17}/> Workflow builder</button><button className={tab === 'dashboard' ? 'active' : ''} onClick={() => setTab('dashboard')}><Activity size={17}/> Operations</button><button className={tab === 'runs' ? 'active' : ''} onClick={() => setTab('runs')}><CirclePlay size={17}/> Execution history</button><button className={tab === 'dlq' ? 'active' : ''} onClick={() => setTab('dlq')}><AlertTriangle size={17}/> Dead-letter queue <span className="nav-count">{dlq.length}</span></button></nav>
      <div className="sidebar-bottom"><div className="status-dot"/> API connection <span className="muted">localhost</span><button className="settings-btn" onClick={() => { const k = prompt('Tenant API key', apiKey); if (k) setApiKey(k); }}><Settings2 size={15}/> API key settings</button></div>
    </aside>
    <main className="main">
      <header className="topbar"><div><div className="breadcrumb">Workspace <span>/</span> {tab === 'canvas' ? 'Workflow builder' : tab === 'dashboard' ? 'Operations' : tab === 'runs' ? 'Execution history' : 'Dead-letter queue'}</div><h1>{tab === 'canvas' ? 'Workflow builder' : tab === 'dashboard' ? 'Operations overview' : tab === 'runs' ? 'Execution history' : 'Dead-letter queue'}</h1></div><div className="top-actions"><span className="live-pill"><i/> SYSTEM ONLINE</span><button className="btn secondary" onClick={newWorkflow}><Plus size={16}/> New workflow</button></div></header>
      {message && <div className="notice" onClick={() => setMessage('')}>{message}<span>×</span></div>}
      {tab === 'canvas' && <>
        <div className="workflow-title-row"><div className="workflow-name"><label>WORKFLOW NAME</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Workflow name"/></div><div className="workflow-actions"><span className={validation.length ? 'validation bad' : 'validation good'}>{validation.length ? <AlertTriangle size={14}/> : <CheckCircle2 size={14}/>} {validation.length ? `${validation.length} validation issue${validation.length > 1 ? 's' : ''}` : 'DAG valid'}</span><button className="btn secondary" disabled={busy} onClick={saveWorkflow}><Save size={16}/> Save</button><button className="btn primary" disabled={busy || validation.length > 0} onClick={runWorkflow}><Zap size={16}/> Run workflow</button></div></div>
        <div className="editor-layout"><section className="canvas-panel"><div className="canvas-toolbar"><div><span className="toolbar-dot"/> CANVAS <span className="divider">/</span> {nodes.length} NODES · {edges.length} CONNECTIONS</div><div className="canvas-tools"><button onClick={() => addNode('log')}><Plus size={14}/> Task</button><button onClick={() => addNode('wait')}>Wait</button><button onClick={() => addNode('fail')}>Failure test</button></div></div><div className="flow-area"><ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={(_, node) => setSelected(node.id)} onPaneClick={() => setSelected(null)} fitView deleteKeyCode={['Backspace', 'Delete']}><Background color="#29334b" gap={20}/><Controls/><MiniMap nodeColor="#6f6bf5" maskColor="rgba(9,14,28,.7)"/></ReactFlow></div><div className="canvas-footer"><span><span className="legend-node"/> Task node</span><span><span className="legend-line"/> Dependency</span><span className="muted">Select a node to configure it · Drag to arrange</span></div></section>
          <aside className="inspector"><div className="inspector-heading"><div><span className="overline">NODE CONFIGURATION</span><h3>{selectedNode ? selectedNode.data.label : 'Select a task'}</h3></div><Settings2 size={18}/></div>{selectedNode ? <><label>Task name</label><input value={selectedNode.data.label || ''} onChange={(e) => updateNode('label', e.target.value)}/><label>Action</label><select value={selectedNode.data.action || 'log'} onChange={(e) => updateNode('action', e.target.value)}><option value="log">Log / notification</option><option value="transform">Transform (demo)</option><option value="wait">Wait</option><option value="fail">Fail (test rollback)</option><option value="record-create">Create database record</option><option value="record-update">Update database record</option><option value="record-delete">Delete database record</option></select>{['record-create','record-update','record-delete'].includes(selectedNode.data.action) && <><label>Record key</label><input maxLength={120} value={selectedNode.data.recordKey || ''} onChange={(e) => updateNode('recordKey', e.target.value)}/>{selectedNode.data.action !== 'record-delete' && <><label>Record value (JSON)</label><textarea rows="3" value={typeof selectedNode.data.recordValue === 'string' ? selectedNode.data.recordValue : JSON.stringify(selectedNode.data.recordValue ?? { status: 'created' }, null, 2)} onChange={(e) => { try { updateNode('recordValue', JSON.parse(e.target.value)); } catch { updateNode('recordValue', e.target.value); } }}/></>}</>}<label>Task message</label><textarea rows="3" value={selectedNode.data.message || ''} onChange={(e) => updateNode('message', e.target.value)}/>{selectedNode.data.action === 'wait' && <><label>Delay (milliseconds)</label><input type="number" min="0" max="10000" value={selectedNode.data.delayMs || 500} onChange={(e) => updateNode('delayMs', Number(e.target.value))}/></>}<label>Retry attempts</label><input type="number" min="0" max="5" value={selectedNode.data.retries ?? 2} onChange={(e) => updateNode('retries', Number(e.target.value))}/><label>Compensation</label><select value={selectedNode.data.compensation || 'log'} onChange={(e) => updateNode('compensation', e.target.value)}><option value="log">Run compensation</option><option value="none">No compensation</option></select><div className="hint">Database record actions have real undo handlers. On failure, completed reversible actions are compensated in reverse order.</div><button className="remove-btn" onClick={() => { setNodes((ns) => ns.filter((n) => n.id !== selected)); setEdges((es) => es.filter((e) => e.source !== selected && e.target !== selected)); setSelected(null); }}>Remove node</button></> : <div className="empty-inspector"><GitBranch size={30}/><p>Click any node on the canvas to edit its task, retry policy, and compensation behavior.</p></div>}</aside></div>
        <div className="bottom-grid"><section className="panel"><div className="panel-title"><div><span className="overline">RECENT WORKFLOWS</span><h3>Saved pipelines</h3></div><button className="text-btn" onClick={loadAll}>Refresh</button></div>{workflows.length ? workflows.slice(0,4).map((w) => <div className="workflow-item" key={w._id}><div className="workflow-icon"><GitBranch size={17}/></div><div className="workflow-item-text"><strong>{w.name}</strong><small>{w.nodes?.length || 0} tasks · Updated {new Date(w.updatedAt).toLocaleDateString()}</small></div><button className="text-btn" onClick={() => openWorkflow(w._id)}>Open</button></div>) : <p className="muted">Save your first workflow to see it here.</p>}</section><section className="panel"><div className="panel-title"><div><span className="overline">LIVE TRACE</span><h3>Execution stream</h3></div><span className="live-pill"><i/> LIVE</span></div><div className="log-list">{logs.slice(0,5).map((l,i) => <div className={`log-row ${l.level}`} key={i}><span className="log-time">{l.time}</span><span>{l.text}</span></div>)}{!logs.length && <p className="muted">Run a workflow to view live events.</p>}</div></section></div>
      </>}
      {tab === 'dashboard' && <div className="dashboard-view"><div className="stats-grid"><Stat icon={<Workflow/>} label="Workflows" value={stats.workflowCount || 0}/><Stat icon={<Activity/>} label="Total executions" value={Object.values(stats.runCounts || {}).reduce((a,b)=>a+b,0)}/><Stat icon={<CheckCircle2/>} label="Completed" value={stats.runCounts?.completed || 0}/><Stat icon={<AlertTriangle/>} label="Dead-letter tasks" value={stats.dlqCount || 0}/></div><section className="panel"><div className="panel-title"><div><span className="overline">RECENT ACTIVITY</span><h3>Latest executions</h3></div><button className="text-btn" onClick={loadAll}>Refresh data</button></div><RunTable runs={runs}/></section></div>}
      {tab === 'runs' && <section className="panel page-panel"><div className="panel-title"><div><span className="overline">RUN LOG</span><h3>All recent executions</h3></div><button className="text-btn" onClick={loadAll}>Refresh</button></div><RunTable runs={runs}/></section>}
      {tab === 'dlq' && <section className="panel page-panel"><div className="panel-title"><div><span className="overline">FAILED TASKS</span><h3>Dead-letter queue</h3></div><button className="text-btn" onClick={loadAll}>Refresh</button></div>{dlq.length ? <div className="table-wrap"><table><thead><tr><th>Task</th><th>Attempts</th><th>Error</th><th>Created</th></tr></thead><tbody>{dlq.map((item) => <tr key={item._id}><td>{item.taskLabel}</td><td>{item.attempts}</td><td className="error-text">{item.error}</td><td>{new Date(item.createdAt).toLocaleString()}</td></tr>)}</tbody></table></div> : <div className="empty-state"><CheckCircle2 size={32}/><h3>Queue is clear</h3><p>Tasks that exhaust their retry policy will appear here.</p></div>}</section>}
      <footer className="footer">FlowSaga Orchestration Engine <span>Educational MVP · Tenant: {tenant}</span></footer>
    </main>
  </div>;
}
function Stat({ icon, label, value }) { return <div className="stat-card"><div className="stat-icon">{icon}</div><span>{label}</span><strong>{value}</strong><small>Current tenant</small></div>; }
function RunTable({ runs }) { return runs?.length ? <div className="table-wrap"><table><thead><tr><th>Workflow</th><th>Status</th><th>Started</th><th>Duration</th></tr></thead><tbody>{runs.map((r) => <tr key={r._id}><td>{r.workflowName || 'Workflow'}</td><td><span className={`status-tag ${r.status}`}>{r.status}</span></td><td>{new Date(r.startedAt || r.createdAt).toLocaleString()}</td><td>{r.finishedAt && r.startedAt ? `${Math.max(0, new Date(r.finishedAt)-new Date(r.startedAt))} ms` : '—'}</td></tr>)}</tbody></table></div> : <div className="empty-state"><Activity size={30}/><p>No executions yet. Save and run a workflow to see activity.</p></div>; }

createRoot(document.getElementById('root')).render(<App/>);

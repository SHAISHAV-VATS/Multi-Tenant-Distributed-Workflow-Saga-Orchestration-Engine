import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import ReactFlow, { addEdge, Background, Controls, MiniMap, useEdgesState, useNodesState } from 'reactflow';
import 'reactflow/dist/style.css';
import axios from 'axios';
import { io } from 'socket.io-client';
import { Activity, AlertTriangle, CheckCircle2, CirclePlay, GitBranch, Layers3, Plus, Save, Settings2, Workflow, Zap, LogOut, LockKeyhole } from 'lucide-react';
import './style.css';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const defaultNodes = [
  { id: 'start-1', type: 'input', position: { x: 80, y: 160 }, data: { label: 'Receive request', action: 'log', message: 'Request received', retries: 1, compensation: 'none' } },
  { id: 'task-2', type: 'default', position: { x: 340, y: 160 }, data: { label: 'Process order', action: 'transform', message: 'Order processed', retries: 2, compensation: 'log' } },
  { id: 'task-3', type: 'default', position: { x: 600, y: 160 }, data: { label: 'Send notification', action: 'log', message: 'Notification sent', retries: 2, compensation: 'log' } }
];
const defaultEdges = [{ id: 'e-start-task', source: 'start-1', target: 'task-2', animated: true }, { id: 'e-task-end', source: 'task-2', target: 'task-3', animated: true }];

function App({ session, onLogout, onHome }) {
  const tenant = session.user.tenantId;
  const token = session.token;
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
  const [apiKeys, setApiKeys] = useState([]);
  const [newKeyName, setNewKeyName] = useState('Integration key');
  const [revealedKey, setRevealedKey] = useState('');

  const api = useMemo(() => axios.create({ baseURL: API, headers: { Authorization: `Bearer ${token}` } }), [token]);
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
      const [w, r, d, dashboard, keys] = await Promise.all([api.get('/api/workflows'), api.get('/api/runs'), api.get('/api/dlq'), api.get('/api/dashboard'), api.get('/api/api-keys')]);
      setWorkflows(w.data); setRuns(r.data); setDlq(d.data); setStats(dashboard.data); setApiKeys(keys.data);
    } catch (e) { setMessage(e.response?.data?.message || 'Could not connect to API. Check that server and MongoDB are running.'); }
  }, [api]);
  useEffect(() => { loadAll(); }, [loadAll]);
  useEffect(() => {
    const socket = io(API, { auth: { token } });
    socket.on('run:started', (data) => addLog(`Run started: ${data.workflowName}`, 'info'));
    socket.on('run:log', (data) => addLog(`${data.nodeId}: ${data.message}`, data.level));
    socket.on('node:status', (data) => addLog(`Node ${data.nodeId} → ${data.status}`, 'info'));
    socket.on('run:finished', (data) => { addLog(`Run finished: ${data.status}${data.error ? ` — ${data.error}` : ''}`, data.status); loadAll(); });
    socket.on('connect_error', () => {});
    return () => socket.disconnect();
  }, [tenant, token, loadAll]);
  const addLog = (text, level = 'info') => setLogs((prev) => [{ text, level, time: new Date().toLocaleTimeString() }, ...prev].slice(0, 100));

  const onConnect = useCallback((params) => setEdges((eds) => addEdge({ ...params, animated: true }, eds)), [setEdges]);
  const addNode = (action = 'log') => {
    const id = `task-${Date.now()}`;
    setNodes((nds) => [...nds, { id, type: 'default', position: { x: 180 + Math.random() * 400, y: 100 + Math.random() * 260 }, data: { label: action === 'wait' ? 'Wait step' : action === 'fail' ? 'Failure test' : action === 'condition' ? 'IF / ELSE condition' : action === 'webhook' ? 'Webhook action' : 'New task', action, message: action === 'fail' ? 'Intentional demo failure' : 'Task completed', delayMs: 500, retries: 2, compensation: 'log' } }]);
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
    try { const raw = window.prompt('Optional workflow input JSON (leave blank for empty input):', '{}'); if (raw === null) { setBusy(false); return; } const payload = raw.trim() ? JSON.parse(raw) : {}; const { data } = await api.post(`/api/workflows/${workflowId}/run`, { payload }); addLog(`Execution ${data.status}`, data.status); await loadAll(); }
    catch (e) { setMessage(e.response?.data?.message || 'Execution failed to start'); }
    finally { setBusy(false); }
  };
  const newWorkflow = () => { setWorkflowId(''); setName('Untitled workflow'); setNodes(defaultNodes); setEdges(defaultEdges); setSelected(null); setTab('canvas'); setMessage('New workflow canvas'); };

  return <div className="app-shell">
    <aside className="sidebar">
      <button className="brand brand-home-button" type="button" onClick={onHome} aria-label="Return to FlowSaga homepage"><span className="brand-mark"><Workflow size={22}/></span><span><strong>FlowSaga</strong><small>WORKFLOW ENGINE</small></span></button>
      <div className="tenant-box"><span className="overline">WORKSPACE</span><div className="tenant-name"><Layers3 size={16}/>{tenant || 'No tenant'}</div><div className="account-caption">Signed in securely</div></div>
      <nav className="nav"><button className={tab === 'canvas' ? 'active' : ''} onClick={() => setTab('canvas')}><GitBranch size={17}/> Workflow builder</button><button className={tab === 'dashboard' ? 'active' : ''} onClick={() => setTab('dashboard')}><Activity size={17}/> Operations</button><button className={tab === 'runs' ? 'active' : ''} onClick={() => setTab('runs')}><CirclePlay size={17}/> Execution history</button><button className={tab === 'dlq' ? 'active' : ''} onClick={() => setTab('dlq')}><AlertTriangle size={17}/> Dead-letter queue <span className="nav-count">{dlq.length}</span></button><button className={tab === 'keys' ? 'active' : ''} onClick={() => setTab('keys')}><LockKeyhole size={17}/> API keys</button></nav>
      <div className="sidebar-bottom"><div className="status-dot"/> API connection <span className="muted">localhost</span><button className="settings-btn" onClick={onLogout}><LogOut size={15}/> Sign out</button></div>
    </aside>
    <main className="main">
      <header className="topbar"><div><div className="breadcrumb">Workspace <span>/</span> {tab === 'canvas' ? 'Workflow builder' : tab === 'dashboard' ? 'Operations' : tab === 'runs' ? 'Execution history' : tab === 'keys' ? 'API key management' : 'Dead-letter queue'}</div><h1>{tab === 'canvas' ? 'Workflow builder' : tab === 'dashboard' ? 'Operations overview' : tab === 'runs' ? 'Execution history' : tab === 'keys' ? 'API key management' : 'Dead-letter queue'}</h1></div><div className="top-actions"><span className="user-chip">{session.user.name}</span><span className="live-pill"><i/> SYSTEM ONLINE</span><button className="btn secondary" onClick={newWorkflow}><Plus size={16}/> New workflow</button><button className="btn secondary" onClick={onLogout}><LogOut size={15}/> Sign out</button></div></header>
      {message && <div className="notice" onClick={() => setMessage('')}>{message}<span>×</span></div>}
      {tab === 'canvas' && <>
        <div className="workflow-title-row"><div className="workflow-name"><label>WORKFLOW NAME</label><input value={name} onChange={(e) => setName(e.target.value)} placeholder="Workflow name"/></div><div className="workflow-actions"><span className={validation.length ? 'validation bad' : 'validation good'}>{validation.length ? <AlertTriangle size={14}/> : <CheckCircle2 size={14}/>} {validation.length ? `${validation.length} validation issue${validation.length > 1 ? 's' : ''}` : 'DAG valid'}</span><button className="btn secondary" disabled={busy} onClick={saveWorkflow}><Save size={16}/> Save</button><button className="btn primary" disabled={busy || validation.length > 0} onClick={runWorkflow}><Zap size={16}/> Run workflow</button></div></div>
        <div className="editor-layout"><section className="canvas-panel"><div className="canvas-toolbar"><div><span className="toolbar-dot"/> CANVAS <span className="divider">/</span> {nodes.length} NODES · {edges.length} CONNECTIONS</div><div className="canvas-tools"><button onClick={() => addNode('log')}><Plus size={14}/> Task</button><button onClick={() => addNode('wait')}>Wait</button><button onClick={() => addNode('fail')}>Failure test</button></div></div><div className="flow-area"><ReactFlow nodes={nodes} edges={edges} onNodesChange={onNodesChange} onEdgesChange={onEdgesChange} onConnect={onConnect} onNodeClick={(_, node) => setSelected(node.id)} onPaneClick={() => setSelected(null)} fitView deleteKeyCode={['Backspace', 'Delete']}><Background color="#29334b" gap={20}/><Controls/><MiniMap nodeColor="#6f6bf5" maskColor="rgba(9,14,28,.7)"/></ReactFlow></div><div className="canvas-footer"><span><span className="legend-node"/> Task node</span><span><span className="legend-line"/> Dependency</span><span className="muted">Select a node to configure it · Drag to arrange</span></div></section>
          <aside className="inspector"><div className="inspector-heading"><div><span className="overline">NODE CONFIGURATION</span><h3>{selectedNode ? selectedNode.data.label : 'Select a task'}</h3></div><Settings2 size={18}/></div>{selectedNode ? <><label>Task name</label><input value={selectedNode.data.label || ''} onChange={(e) => updateNode('label', e.target.value)}/><label>Action</label><select value={selectedNode.data.action || 'log'} onChange={(e) => updateNode('action', e.target.value)}><option value="log">Log / notification</option><option value="transform">Transform (demo)</option><option value="wait">Wait</option><option value="fail">Fail (test rollback)</option><option value="record-create">Create database record</option><option value="record-update">Update database record</option><option value="record-delete">Delete database record</option><option value="condition">IF / ELSE condition</option><option value="http-request">External HTTP request</option><option value="webhook">Webhook</option><option value="script-transform">Declarative transform</option></select>{['record-create','record-update','record-delete'].includes(selectedNode.data.action) && <><label>Record key</label><input maxLength={120} value={selectedNode.data.recordKey || ''} onChange={(e) => updateNode('recordKey', e.target.value)}/>{selectedNode.data.action !== 'record-delete' && <><label>Record value (JSON)</label><textarea rows="3" value={typeof selectedNode.data.recordValue === 'string' ? selectedNode.data.recordValue : JSON.stringify(selectedNode.data.recordValue ?? { status: 'created' }, null, 2)} onChange={(e) => { try { updateNode('recordValue', JSON.parse(e.target.value)); } catch { updateNode('recordValue', e.target.value); } }}/></>}</>}<label>Task message</label><textarea rows="3" value={selectedNode.data.message || ''} onChange={(e) => updateNode('message', e.target.value)}/>{selectedNode.data.action === 'condition' && <><label>Context value path</label><input value={selectedNode.data.conditionPath || 'input.status'} onChange={(e) => updateNode('conditionPath', e.target.value)} placeholder="input.status"/><label>Condition operator</label><select value={selectedNode.data.conditionOperator || 'truthy'} onChange={(e) => updateNode('conditionOperator', e.target.value)}>{['truthy','exists','equals','not-equals','greater-than','less-than','contains'].map(x => <option key={x} value={x}>{x}</option>)}</select><label>Compare value (JSON)</label><input value={typeof selectedNode.data.conditionValue === 'string' ? selectedNode.data.conditionValue : JSON.stringify(selectedNode.data.conditionValue ?? '')} onChange={(e) => { try { updateNode('conditionValue', JSON.parse(e.target.value)); } catch { updateNode('conditionValue', e.target.value); } }}/><div className="hint">Connect two outgoing edges and set each edge's branch below to TRUE or FALSE.</div>{edges.filter(e => e.source === selectedNode.id).map(e => <div className="workflow-item" key={e.id}><span>To {nodes.find(n => n.id === e.target)?.data?.label || e.target}</span><select value={e.label || ''} onChange={(ev) => setEdges(es => es.map(x => x.id === e.id ? { ...x, label: ev.target.value } : x))}><option value="">Choose branch</option><option value="true">TRUE</option><option value="false">FALSE</option></select></div>)}</>}{['http-request','webhook'].includes(selectedNode.data.action) && <><label>Request URL (public HTTPS endpoint)</label><input value={selectedNode.data.requestUrl || ''} onChange={(e) => updateNode('requestUrl', e.target.value)} placeholder="https://api.example.com/action"/><label>HTTP method</label><select value={selectedNode.data.requestMethod || 'POST'} onChange={(e) => updateNode('requestMethod', e.target.value)}>{['GET','POST','PUT','PATCH','DELETE'].map(x => <option key={x}>{x}</option>)}</select><label>Request body (JSON)</label><textarea rows="3" value={JSON.stringify(selectedNode.data.requestBody ?? {}, null, 2)} onChange={(e) => { try { updateNode('requestBody', JSON.parse(e.target.value)); } catch {} }}/><label>External compensation</label><select value={selectedNode.data.compensation || 'none'} onChange={(e) => updateNode('compensation', e.target.value)}><option value="none">No external compensation</option><option value="http">Call compensation endpoint on rollback</option></select>{selectedNode.data.compensation === 'http' && <><label>Compensation URL</label><input value={selectedNode.data.compensationUrl || ''} onChange={(e) => updateNode('compensationUrl', e.target.value)}/><label>Compensation method</label><select value={selectedNode.data.compensationMethod || 'POST'} onChange={(e) => updateNode('compensationMethod', e.target.value)}>{['POST','PUT','PATCH','DELETE'].map(x => <option key={x}>{x}</option>)}</select><label>Compensation body (JSON)</label><textarea rows="3" value={JSON.stringify(selectedNode.data.compensationBody ?? {}, null, 2)} onChange={(e) => { try { updateNode('compensationBody', JSON.parse(e.target.value)); } catch {} }}/></>}</>}{selectedNode.data.action === 'wait' && <><label>Delay (milliseconds)</label><input type="number" min="0" max="10000" value={selectedNode.data.delayMs || 500} onChange={(e) => updateNode('delayMs', Number(e.target.value))}/></>}<label>Retry attempts</label><input type="number" min="0" max="5" value={selectedNode.data.retries ?? 2} onChange={(e) => updateNode('retries', Number(e.target.value))}/><label>Retry strategy</label><select value={selectedNode.data.retryStrategy || 'exponential'} onChange={(e) => updateNode('retryStrategy', e.target.value)}><option value="exponential">Exponential backoff</option><option value="linear">Linear backoff</option><option value="fixed">Fixed delay</option></select><label>Base retry delay (ms)</label><input type="number" min="100" max="30000" value={selectedNode.data.retryDelayMs ?? 500} onChange={(e) => updateNode('retryDelayMs', Number(e.target.value))}/><label>Maximum retry delay (ms)</label><input type="number" min="100" max="60000" value={selectedNode.data.maxRetryDelayMs ?? 8000} onChange={(e) => updateNode('maxRetryDelayMs', Number(e.target.value))}/><label>Compensation</label><select value={selectedNode.data.compensation || 'log'} onChange={(e) => updateNode('compensation', e.target.value)}><option value="log">Run compensation</option><option value="none">No compensation</option><option value="http">External HTTP compensation</option></select><div className="hint">Database record actions have real undo handlers. On failure, completed reversible actions are compensated in reverse order.</div><button className="remove-btn" onClick={() => { setNodes((ns) => ns.filter((n) => n.id !== selected)); setEdges((es) => es.filter((e) => e.source !== selected && e.target !== selected)); setSelected(null); }}>Remove node</button></> : <div className="empty-inspector"><GitBranch size={30}/><p>Click any node on the canvas to edit its task, retry policy, and compensation behavior.</p></div>}</aside></div>
        <div className="bottom-grid"><section className="panel"><div className="panel-title"><div><span className="overline">RECENT WORKFLOWS</span><h3>Saved pipelines</h3></div><button className="text-btn" onClick={loadAll}>Refresh</button></div>{workflows.length ? workflows.slice(0,4).map((w) => <div className="workflow-item" key={w._id}><div className="workflow-icon"><GitBranch size={17}/></div><div className="workflow-item-text"><strong>{w.name}</strong><small>{w.nodes?.length || 0} tasks · Updated {new Date(w.updatedAt).toLocaleDateString()}</small></div><button className="text-btn" onClick={() => openWorkflow(w._id)}>Open</button></div>) : <p className="muted">Save your first workflow to see it here.</p>}</section><section className="panel"><div className="panel-title"><div><span className="overline">LIVE TRACE</span><h3>Execution stream</h3></div><span className="live-pill"><i/> LIVE</span></div><div className="log-list">{logs.slice(0,5).map((l,i) => <div className={`log-row ${l.level}`} key={i}><span className="log-time">{l.time}</span><span>{l.text}</span></div>)}{!logs.length && <p className="muted">Run a workflow to view live events.</p>}</div></section></div>
      </>}
      {tab === 'dashboard' && <div className="dashboard-view"><div className="stats-grid"><Stat icon={<Workflow/>} label="Workflows" value={stats.workflowCount || 0}/><Stat icon={<Activity/>} label="Total executions" value={stats.metrics?.totalRuns ?? Object.values(stats.runCounts || {}).reduce((a,b)=>a+b,0)}/><Stat icon={<CheckCircle2/>} label="Average latency" value={`${stats.metrics?.averageDurationMs || 0} ms`}/><Stat icon={<AlertTriangle/>} label="Failure rate" value={`${stats.metrics?.failureRate || 0}%`}/></div><div className="bottom-grid"><section className="panel"><div className="panel-title"><div><span className="overline">TENANT QUOTAS</span><h3>Usage and limits</h3></div></div><p>Workflows: <strong>{stats.quotas?.workflowUsage || 0} / {stats.quotas?.workflows || 100}</strong></p><p>Daily run quota: <strong>{stats.quotas?.runsPerDay || 1000}</strong></p><p>API requests/minute: <strong>{stats.quotas?.requestsPerMinute || 120}</strong></p><p className="muted">Workflow creation and daily run limits are enforced by the API. Request limits are enforced per tenant.</p></section><section className="panel"><div className="panel-title"><div><span className="overline">FAILURE HEATMAP</span><h3>Failures · last 7 days</h3></div></div>{stats.failureHeatmap?.length ? stats.failureHeatmap.map((day) => <div className="workflow-item" key={day._id}><strong>{day._id}</strong><span>{day.count} failed / compensated runs</span></div>) : <p className="muted">No failures recorded in the last 7 days.</p>}<p className="muted">Maximum recorded run duration: {stats.metrics?.maxDurationMs || 0} ms</p></section></div><section className="panel"><div className="panel-title"><div><span className="overline">RECENT ACTIVITY</span><h3>Latest executions</h3></div><button className="text-btn" onClick={loadAll}>Refresh data</button></div><RunTable runs={runs}/></section></div>}
      {tab === 'runs' && <section className="panel page-panel"><div className="panel-title"><div><span className="overline">RUN LOG</span><h3>All recent executions</h3></div><button className="text-btn" onClick={loadAll}>Refresh</button></div><RunTable runs={runs}/></section>}
      {tab === 'dlq' && <section className="panel page-panel"><div className="panel-title"><div><span className="overline">FAILED TASKS</span><h3>Dead-letter queue</h3></div><button className="text-btn" onClick={loadAll}>Refresh</button></div>{dlq.length ? <div className="table-wrap"><table><thead><tr><th>Task</th><th>Attempts</th><th>Error</th><th>Status</th><th>Created</th><th>Recovery</th></tr></thead><tbody>{dlq.map((item) => <tr key={item._id}><td>{item.taskLabel}</td><td>{item.attempts}</td><td className="error-text">{item.error}</td><td>{item.status || 'open'}</td><td>{new Date(item.createdAt).toLocaleString()}</td><td>{item.status === 'open' ? <><button className="text-btn" onClick={async () => { try { const { data } = await api.post(`/api/dlq/${item._id}/replay`); setMessage(`Replay ${data.status}: ${data.runId}`); await loadAll(); } catch (e) { setMessage(e.response?.data?.message || 'Replay failed'); } }}>Replay workflow</button><button className="text-btn" onClick={async () => { try { await api.patch(`/api/dlq/${item._id}/resolve`); await loadAll(); } catch (e) { setMessage(e.response?.data?.message || 'Could not resolve item'); } }}>Mark resolved</button></> : '—'}</td></tr>)}</tbody></table></div> : <div className="empty-state"><CheckCircle2 size={32}/><h3>Queue is clear</h3><p>Tasks that exhaust their retry policy will appear here.</p></div>}</section>}
      {tab === 'keys' && <section className="panel page-panel"><div className="panel-title"><div><span className="overline">TENANT CREDENTIALS</span><h3>API key management</h3></div></div><p className="muted">Keys are stored as SHA-256 hashes. Plaintext is shown only once when created or rotated.</p><div className="workflow-title-row"><div className="workflow-name"><label>KEY NAME</label><input value={newKeyName} onChange={e => setNewKeyName(e.target.value)} maxLength={80}/></div><button className="btn primary" onClick={async () => { try { const {data} = await api.post('/api/api-keys', {name:newKeyName}); setRevealedKey(data.key); await loadAll(); } catch(e) { setMessage(e.response?.data?.message || 'Could not create key'); } }}>Create API key</button></div>{revealedKey && <div className="notice">New key — copy it now: <code>{revealedKey}</code><button className="text-btn" onClick={() => navigator.clipboard.writeText(revealedKey)}>Copy</button><button className="text-btn" onClick={() => setRevealedKey('')}>Hide</button></div>}<div className="table-wrap"><table><thead><tr><th>Name</th><th>Prefix</th><th>Created</th><th>Last used</th><th>Status</th><th>Actions</th></tr></thead><tbody>{apiKeys.map(k => <tr key={k._id}><td>{k.name}</td><td><code>{k.prefix}…</code></td><td>{new Date(k.createdAt).toLocaleString()}</td><td>{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : 'Never'}</td><td>{k.revokedAt ? 'Revoked' : 'Active'}</td><td>{!k.revokedAt && <><button className="text-btn" onClick={async () => { if(!confirm('Rotate this key? The old key stops working immediately.')) return; try { const {data}=await api.post(`/api/api-keys/${k._id}/rotate`); setRevealedKey(data.key); await loadAll(); } catch(e) { setMessage(e.response?.data?.message || 'Rotation failed'); } }}>Rotate</button><button className="text-btn" onClick={async () => { if(!confirm('Revoke this key?')) return; try { await api.delete(`/api/api-keys/${k._id}`); await loadAll(); } catch(e) { setMessage(e.response?.data?.message || 'Revocation failed'); } }}>Revoke</button></>}</td></tr>)}</tbody></table></div></section>}
      <footer className="footer">FlowSaga Orchestration Engine <span>Educational MVP · Tenant: {tenant}</span></footer>
    </main>
  </div>;
}
function Stat({ icon, label, value }) { return <div className="stat-card"><div className="stat-icon">{icon}</div><span>{label}</span><strong>{value}</strong><small>Current tenant</small></div>; }
function RunTable({ runs }) { return runs?.length ? <div className="table-wrap"><table><thead><tr><th>Workflow</th><th>Status</th><th>Started</th><th>Duration</th></tr></thead><tbody>{runs.map((r) => <tr key={r._id}><td>{r.workflowName || 'Workflow'}</td><td><span className={`status-tag ${r.status}`}>{r.status}</span></td><td>{new Date(r.startedAt || r.createdAt).toLocaleString()}</td><td>{r.finishedAt && r.startedAt ? `${Math.max(0, new Date(r.finishedAt)-new Date(r.startedAt))} ms` : '—'}</td></tr>)}</tbody></table></div> : <div className="empty-state"><Activity size={30}/><p>No executions yet. Save and run a workflow to see activity.</p></div>; }


function HomePage({ onLogin, onRegister, signedIn = false, userName = '', onWorkspace, onLogout }) {
  const primaryAction = signedIn ? onWorkspace : onRegister;
  return <div className="home-page">
    <header className="home-nav">
      <a className="home-brand" href="#top" aria-label="FlowSaga homepage">
        <span className="home-brand-mark"><Workflow size={22}/></span>
        <span><strong>FlowSaga</strong><small>WORKFLOW ORCHESTRATION ENGINE</small></span>
      </a>
      <nav className="home-nav-links">
        <a href="#features">Features</a>
        <a href="#how-it-works">How it works</a>
      </nav>
      <div className="home-nav-actions">
        {signedIn ? <>
          <span className="home-user-greeting">Signed in as {userName}</span>
          <button className="home-cta small" onClick={onWorkspace}>Open workspace <span>→</span></button>
          <button className="home-signin" onClick={onLogout}>Sign out</button>
        </> : <>
          <button className="home-signin" onClick={onLogin}>Sign in</button>
          <button className="home-cta small" onClick={onRegister}>Get started <span>→</span></button>
        </>}
      </div>
    </header>

    <main id="top">
      <section className="home-hero">
        <div className="home-glow home-glow-one"/><div className="home-glow home-glow-two"/>
        <div className="home-hero-copy">
          <div className="home-kicker"><span/> VISUAL WORKFLOW ORCHESTRATION</div>
          <h1>Build resilient workflows.<br/><em>Stay in control.</em></h1>
          <p className="home-lead">Design, execute, and monitor multi-step workflows from one workspace. FlowSaga brings visual orchestration, live execution insights, and recovery tools together.</p>
          <div className="home-hero-actions">
            {signedIn ? <button className="home-cta" onClick={primaryAction}>Open your workspace <span>→</span></button> : <><button className="home-cta" onClick={onRegister}>Create your workspace <span>→</span></button><button className="home-secondary-cta" onClick={onLogin}>I already have an account</button></>}
          </div>
          <div className="home-proof"><span><CheckCircle2 size={15}/> Visual workflow builder</span><span><CheckCircle2 size={15}/> Live execution tracing</span><span><CheckCircle2 size={15}/> Tenant-aware workspaces</span></div>
        </div>
        <div className="home-preview-wrap">
          <div className="home-preview">
            <div className="preview-top"><div className="preview-dots"><i/><i/><i/></div><span>FLOWSAGA / WORKFLOW BUILDER</span><b>● LIVE</b></div>
            <div className="preview-content">
              <div className="preview-side"><div className="preview-side-logo"><Workflow size={17}/></div><i/><i/><i/><i/></div>
              <div className="preview-board">
                <div className="preview-board-head"><span>Order processing</span><small>● DAG VALID</small></div>
                <div className="preview-flow">
                  <div className="preview-node"><span className="node-symbol">◉</span><b>Receive request</b><small>Trigger</small></div>
                  <div className="preview-connector"><i/></div>
                  <div className="preview-node"><span className="node-symbol purple">↗</span><b>Process order</b><small>Transform</small></div>
                  <div className="preview-connector"><i/></div>
                  <div className="preview-node"><span className="node-symbol green">✓</span><b>Send notification</b><small>Task complete</small></div>
                </div>
                <div className="preview-bottom"><span><i/> Execution trace connected</span><span>3 tasks · 1 workflow</span></div>
              </div>
            </div>
          </div>
          <div className="preview-float"><span className="float-check"><CheckCircle2 size={16}/></span><span><b>Workflow completed</b><small>Execution status updated</small></span></div>
        </div>
      </section>

      <section className="home-metrics">
        <div><strong>Visual</strong><span>Workflow design</span></div>
        <div><strong>Live</strong><span>Execution monitoring</span></div>
        <div><strong>Resilient</strong><span>Retry and compensation</span></div>
        <div><strong>Isolated</strong><span>Tenant-aware data</span></div>
      </section>

      <section className="home-features" id="features">
        <div className="home-section-heading"><span className="home-kicker">BUILT FOR CONTROL</span><h2>Everything you need to orchestrate.</h2><p>Move from workflow design to execution visibility without losing sight of what happens at every step.</p></div>
        <div className="home-feature-grid">
          <article className="home-feature-card"><div className="feature-icon violet"><GitBranch size={21}/></div><h3>Visual workflow builder</h3><p>Create task pipelines on an interactive canvas. Connect nodes, configure actions, and validate workflow structure.</p></article>
          <article className="home-feature-card"><div className="feature-icon blue"><Activity size={21}/></div><h3>Live execution insights</h3><p>Follow workflow runs and node-level events through a real-time execution stream.</p></article>
          <article className="home-feature-card"><div className="feature-icon green"><Zap size={21}/></div><h3>Failure recovery</h3><p>Configure retries and compensation actions to help recover from failed workflow steps.</p></article>
          <article className="home-feature-card"><div className="feature-icon amber"><Layers3 size={21}/></div><h3>Tenant-aware workspaces</h3><p>Keep workflow data organized within the workspace associated with each account.</p></article>
          <article className="home-feature-card"><div className="feature-icon violet"><GitBranch size={21}/></div><h3>Conditional branching</h3><p>Route workflow execution through IF/ELSE conditions based on values in the run context.</p></article>
          <article className="home-feature-card"><div className="feature-icon blue"><Zap size={21}/></div><h3>API and webhook actions</h3><p>Connect workflow steps to external HTTPS endpoints and configure compensation actions.</p></article>
          <article className="home-feature-card"><div className="feature-icon green"><AlertTriangle size={21}/></div><h3>Failure handling and DLQ</h3><p>Inspect failed executions, review their status, and use dead-letter queue tools for recovery.</p></article>
          <article className="home-feature-card"><div className="feature-icon amber"><LockKeyhole size={21}/></div><h3>Integration credentials</h3><p>Create, rotate, and revoke tenant-scoped API keys for external integrations.</p></article>
        </div>
      </section>

      <section className="home-how" id="how-it-works">
        <div><span className="home-kicker">A CLEAR WORKFLOW</span><h2>Design. Execute. Observe.</h2><p>Build a workflow visually, run it through the orchestration engine, and review its execution history and failures.</p><button className="home-cta" onClick={primaryAction}>{signedIn ? 'Open workspace' : 'Get started'} <span>→</span></button></div>
        <div className="home-steps">
          <div><b>01</b><span><strong>Design</strong><small>Arrange and connect workflow nodes.</small></span></div>
          <div><b>02</b><span><strong>Execute</strong><small>Save and run your workflow.</small></span></div>
          <div><b>03</b><span><strong>Monitor</strong><small>Review live events, run history, and failures.</small></span></div>
        </div>
      </section>
      <section className="home-bottom-cta"><span className="home-kicker">START BUILDING</span><h2>Your workflows, one clear view.</h2><p>Create a workspace and start exploring FlowSaga.</p><button className="home-cta" onClick={primaryAction}>{signedIn ? 'Go to your workspace' : 'Create a free workspace'} <span>→</span></button></section>
    </main>
    <footer className="home-footer"><span>© {new Date().getFullYear()} FlowSaga</span><span>Multi-Tenant Distributed Workflow Saga Orchestration Engine</span></footer>
  </div>;
}

function AuthPage({ onAuthenticated, onHome, initialMode = 'login' }) {
  const [mode, setMode] = useState(initialMode);
  const [form, setForm] = useState({ name: '', email: '', password: '', workspace: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const { data } = await axios.post(`${API}/api/auth/${mode === 'login' ? 'login' : 'register'}`, form);
      onAuthenticated(data);
    } catch (err) { setError(err.response?.data?.message || 'Unable to connect to FlowSaga. Check the API server.'); }
    finally { setBusy(false); }
  };
  return <div className="auth-screen">
    <div className="auth-decoration auth-decoration-one"/><div className="auth-decoration auth-decoration-two"/>
    <section className="auth-card">
      <button className="auth-home-link" type="button" onClick={onHome}>← Back to homepage</button>
      <button className="auth-brand auth-brand-button" type="button" onClick={onHome} aria-label="Return to FlowSaga homepage"><span className="brand-mark"><Workflow size={23}/></span><span><strong>FlowSaga</strong><small>WORKFLOW ORCHESTRATION ENGINE</small></span></button>
      <div className="auth-intro"><span className="auth-eyebrow"><LockKeyhole size={13}/> SECURE WORKSPACE ACCESS</span><h1>{mode === 'login' ? 'Welcome back.' : 'Create your workspace.'}</h1><p>{mode === 'login' ? 'Sign in to manage and orchestrate your workflows.' : 'Set up your account and start building reliable workflows.'}</p></div>
      <form className="auth-form" onSubmit={submit}>
        {mode === 'register' && <><label>YOUR NAME</label><input autoComplete="name" value={form.name} onChange={(e) => update('name', e.target.value)} placeholder="e.g. Alex Morgan" required minLength={2} maxLength={80}/><label>WORKSPACE NAME</label><input value={form.workspace} onChange={(e) => update('workspace', e.target.value)} placeholder="e.g. Acme Operations" required minLength={2} maxLength={60}/></>}
        <label>EMAIL ADDRESS</label><input type="email" autoComplete="email" value={form.email} onChange={(e) => update('email', e.target.value)} placeholder="you@company.com" required/>
        <label>PASSWORD</label><input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={form.password} onChange={(e) => update('password', e.target.value)} placeholder="At least 8 characters" required minLength={8} maxLength={72}/>
        {error && <div className="auth-error" role="alert">{error}</div>}
        <button className="auth-submit" type="submit" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in to FlowSaga' : 'Create account'} <span>→</span></button>
      </form>
      <div className="auth-switch">{mode === 'login' ? 'New to FlowSaga?' : 'Already have an account?'} <button onClick={() => { setMode(mode === 'login' ? 'register' : 'login'); setError(''); }}> {mode === 'login' ? 'Create an account' : 'Sign in'}</button></div>
      <div className="auth-footnote">Your workspace data is isolated by tenant. Passwords are securely hashed before storage.</div>
    </section>
  </div>;
}

function Root() {
  const [session, setSession] = useState(null);
  const [checking, setChecking] = useState(true);
  const [page, setPage] = useState('home');
  const [authMode, setAuthMode] = useState('login');
  const logout = () => { localStorage.removeItem('flowsagaSession'); setSession(null); setPage('home'); };
  useEffect(() => {
    const saved = localStorage.getItem('flowsagaSession');
    if (!saved) { setChecking(false); return; }
    try {
      const parsed = JSON.parse(saved);
      axios.get(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${parsed.token}` } })
        .then(({ data }) => setSession({ token: parsed.token, user: data.user }))
        .catch(() => localStorage.removeItem('flowsagaSession'))
        .finally(() => setChecking(false));
    } catch { localStorage.removeItem('flowsagaSession'); setChecking(false); }
  }, []);
  const authenticate = (data) => { const next = { token: data.token, user: data.user }; localStorage.setItem('flowsagaSession', JSON.stringify(next)); setSession(next); setPage('home'); };
  if (checking) return <div className="auth-loading">Loading FlowSaga…</div>;
  if (page === 'auth' && !session) return <AuthPage initialMode={authMode} onHome={() => setPage('home')} onAuthenticated={authenticate}/>;
  if (session && page === 'workspace') return <App session={session} onLogout={logout} onHome={() => setPage('home')}/>;
  return <HomePage
    signedIn={Boolean(session)}
    userName={session?.user?.name || ''}
    onWorkspace={() => setPage('workspace')}
    onLogout={logout}
    onLogin={() => { setAuthMode('login'); setPage('auth'); }}
    onRegister={() => { setAuthMode('register'); setPage('auth'); }}
  />;
}

createRoot(document.getElementById('root')).render(<Root/>);

import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Braces, Copy, Play, Terminal, Wrench } from 'lucide-react';
import { api, type ToolDef } from '../api';
import { Attribution, Spinner } from './ui';

function Json({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (value === null) return <span className="json-null">null</span>;
  if (typeof value === 'string') return <span className="json-str">"{value}"</span>;
  if (typeof value === 'number') return <span className="json-num">{value}</span>;
  if (typeof value === 'boolean') return <span className="json-bool">{String(value)}</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="json-null">[]</span>;
    return (
      <>
        {'['}
        {value.map((v, i) => (
          <div key={i} style={{ paddingLeft: 14 }}>
            <Json value={v} depth={depth + 1} />
            {i < value.length - 1 ? ',' : ''}
          </div>
        ))}
        {']'}
      </>
    );
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    return (
      <>
        {'{'}
        {entries.map(([k, v], i) => (
          <div key={k} style={{ paddingLeft: 14 }}>
            <span className="json-key">"{k}"</span>
            {': '}
            <Json value={v} depth={depth + 1} />
            {i < entries.length - 1 ? ',' : ''}
          </div>
        ))}
        {'}'}
      </>
    );
  }
  return <span>{String(value)}</span>;
}

const EXAMPLES: Record<string, string> = {
  audit_solana_token: JSON.stringify({ mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', amountSol: 1, slippageBps: 100 }, null, 2),
  check_swap_guard: JSON.stringify({ mint: 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263', amountSol: 5, slippageBps: 100, maxPriceImpactPct: 1 }, null, 2),
  scan_new_solana_pools: JSON.stringify({ limit: 5, minLiquidityUsd: 5000 }, null, 2),
  get_guard_policy: '{}',
};

const CONFIGS = [
  {
    id: 'claude',
    label: 'Claude Code',
    lang: 'bash',
    code: `# from the project root
claude mcp add sentinelgecko -- npx tsx src/mcp-server.ts`,
  },
  {
    id: 'json',
    label: 'mcp.json',
    lang: 'json',
    code: `{
  "mcpServers": {
    "sentinelgecko": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/long-tail-hackathon/src/mcp-server.ts"],
      "env": {
        "COINGECKO_API_KEY": "your-coingecko-pro-api-key"
      }
    }
  }
}`,
  },
  {
    id: 'http',
    label: 'Streamable HTTP',
    lang: 'json',
    code: `{
  "mcpServers": {
    "sentinelgecko": {
      "type": "http",
      "url": "http://localhost:8787/mcp"
    }
  }
}`,
  },
];

export function McpView() {
  const [tools, setTools] = useState<ToolDef[]>([]);
  const [tab, setTab] = useState('claude');
  const [tool, setTool] = useState('audit_solana_token');
  const [args, setArgs] = useState(EXAMPLES.audit_solana_token);
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    api.tools().then((r) => setTools(r.tools)).catch(() => undefined);
  }, []);

  const active = useMemo(() => CONFIGS.find((c) => c.id === tab) || CONFIGS[0], [tab]);

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
      setTimeout(() => setCopied(null), 1400);
    } catch {
      /* ignore */
    }
  };

  const run = async () => {
    setRunning(true);
    setError(null);
    setOutput(null);
    try {
      const parsed = JSON.parse(args);
      const res = await api.callTool(tool, parsed);
      setOutput(res.result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="page page-narrow">
      <div className="hero" style={{ marginBottom: 18 }}>
        <div className="hero-copy">
          <div className="eyebrow">Agent surface</div>
          <h1 className="h1">Plug the guard into any agent.</h1>
          <p className="sub">
            SentinelGecko ships an MCP server with four tools. Any MCP client — Claude Code, Cursor, a custom trading agent — can call the
            same audit engine the console uses, and refuse a swap before it is signed.
          </p>
        </div>
        <div className="chip chip-accent">
          <Terminal size={12} /> stdio + streamable HTTP
        </div>
      </div>

      <div className="split">
        <div className="grid" style={{ gap: 14 }}>
          <div className="panel">
            <div className="panel-head">
              <div className="h3">
                <Wrench size={15} /> Tools exposed
              </div>
              <div className="right">
                <span className="hint">{tools.length} registered</span>
              </div>
            </div>
            <div className="panel-body">
              {tools.length === 0 && <div className="hint">Loading tool registry…</div>}
              {tools.map((t) => (
                <div className="tool-card" key={t.name}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="tname">{t.name}</span>
                    <button
                      className="copy-btn"
                      style={{ marginLeft: 'auto' }}
                      onClick={() => {
                        setTool(t.name);
                        setArgs(EXAMPLES[t.name] || '{}');
                        setOutput(null);
                        setError(null);
                      }}
                    >
                      load in tester
                    </button>
                  </div>
                  <div className="tdesc">{t.title}</div>
                  <div className="tschema">
                    {Object.keys((t.inputSchema as { properties?: Record<string, unknown> }).properties || {}).join(' · ') || 'no parameters'}
                  </div>
                </div>
              ))}
            </div>
            <div className="panel-foot">
              <Braces size={11} /> the tester below calls the exact same handlers the MCP server registers
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <div className="h3">
                <ArrowRight size={15} /> Agent loop
              </div>
              <div className="right">
                <span className="tag cyan">guard before sign</span>
              </div>
            </div>
            <div className="panel-body">
              <div className="flowmap" style={{ gap: 7 }}>
                {[
                  ['01', 'Scan', 'scan_new_solana_pools → shortlist pools with depth above your floor'],
                  ['02', 'Audit', 'audit_solana_token → contract, holders, flow, execution'],
                  ['03', 'Gate', 'check_swap_guard → allowed / reasons for this exact size'],
                  ['04', 'Receipt', 'log receiptId · auditedAt so the refusal is auditable'],
                ].map(([n, t, d]) => (
                  <div key={n} className="flow-node" style={{ padding: '8px 11px' }}>
                    <span className="ico" style={{ fontFamily: 'var(--mono)', fontSize: 10 }}>{n}</span>
                    <div>
                      <div className="t" style={{ fontSize: 12 }}>{t}</div>
                      <div className="d" style={{ fontSize: 10.5 }}>{d}</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="code" style={{ marginTop: 12 }}>
                <div className="code-head">agent.ts</div>
                <pre style={{ fontSize: 10.5 }}>{`const gate = await mcp.call('check_swap_guard', {
  mint, amountSol: 2, maxPriceImpactPct: 1
});
if (!gate.allowed) throw new Error(gate.reasons.join('; '));
await wallet.signAndSend(swap);`}</pre>
              </div>
            </div>
          </div>
        </div>

        <div className="grid" style={{ gap: 14 }}>
          <div className="panel">
            <div className="panel-head">
              <div className="h3">
                <Terminal size={15} /> Connect a client
              </div>
              <div className="right">
                <div className="seg">
                  {CONFIGS.map((c) => (
                    <button key={c.id} className={tab === c.id ? 'active' : ''} onClick={() => setTab(c.id)}>
                      {c.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="panel-body">
              <div className="code">
                <div className="code-head">
                  <span>{active.lang}</span>
                  <span className="right">
                    <button className={`copy-btn ${copied === active.id ? 'done' : ''}`} onClick={() => copy(active.id, active.code)}>
                      <Copy size={10} /> {copied === active.id ? 'copied' : 'copy'}
                    </button>
                  </span>
                </div>
                <pre>{active.code}</pre>
              </div>
              <div className="hint" style={{ marginTop: 10, lineHeight: 1.7 }}>
                The stdio server needs the same <code style={{ color: 'var(--mint)' }}>COINGECKO_API_KEY</code> as the console. The HTTP
                transport is stateless and already mounted at <code style={{ color: 'var(--mint)' }}>/mcp</code>.
              </div>
            </div>
          </div>

          <div className="panel">
            <div className="panel-head">
              <div className="h3">
                <Play size={15} /> Live tool call
              </div>
              <div className="right">
                <select className="input" value={tool} onChange={(e) => { setTool(e.target.value); setArgs(EXAMPLES[e.target.value] || '{}'); }} style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>
                  {Object.keys(EXAMPLES).map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
                <button className="btn btn-primary btn-sm" onClick={run} disabled={running}>
                  {running ? <Spinner /> : <ArrowRight size={13} />} Run
                </button>
              </div>
            </div>
            <div className="panel-body">
              <div className="label" style={{ marginBottom: 6 }}>
                arguments (JSON)
              </div>
              <textarea className="input" value={args} onChange={(e) => setArgs(e.target.value)} spellCheck={false} />
              {error && (
                <div className="alert" style={{ marginTop: 10 }}>
                  <span>⚠</span>
                  <div>{error}</div>
                </div>
              )}
              <div className="code" style={{ marginTop: 10 }}>
                <div className="code-head">
                  <span>result · {tool}</span>
                  <span className="right">{output ? 'JSON' : running ? 'running…' : 'idle'}</span>
                </div>
                <pre className="json-out" style={{ minHeight: 120 }}>
                  {output ? <Json value={output} /> : running ? 'Running audit…' : 'Run a tool to see its real response.'}
                </pre>
              </div>
            </div>
            <div className="panel-foot">
              <span style={{ marginLeft: 'auto' }}>
                <Attribution compact />
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

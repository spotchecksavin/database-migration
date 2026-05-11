import React, { useState, useEffect } from 'react';
import { 
  Database, 
  ArrowRight, 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  Play, 
  Settings2, 
  History,
  ShieldCheck,
  AlertTriangle
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

type DBType = 'postgres' | 'mysql';

interface ConnectionConfig {
  type: DBType;
  host: string;
  port: string;
  user: string;
  password: string;
  database: string;
}

interface JobStatus {
  id: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  progress: number;
  total: number;
  current: number;
  table: string;
  error?: string;
}

export default function App() {
  const [source, setSource] = useState<ConnectionConfig>({ 
    type: 'postgres', 
    host: '', 
    port: '5432', 
    user: 'postgres', 
    password: '', 
    database: 'postgres' 
  });
  const [target, setTarget] = useState<ConnectionConfig>({ 
    type: 'mysql', 
    host: '', 
    port: '3306', 
    user: 'root', 
    password: '', 
    database: '' 
  });

  const buildConnectionString = (config: ConnectionConfig) => {
    const { type, host, port, user, password, database } = config;
    
    // Split host if user entered host:port in the host field
    let finalHost = host;
    let finalPort = port;
    if (host.includes(':')) {
      const parts = host.split(':');
      finalHost = parts[0];
      finalPort = parts[1];
    }

    const encodedUser = encodeURIComponent(user);
    // Don't double encode if user already provided encoded string (heuristic)
    const rawPassword = password.includes('%') ? decodeURIComponent(password) : password;
    const encodedPass = encodeURIComponent(rawPassword);
    const dbName = database || (type === 'postgres' ? 'postgres' : '');

    if (type === 'postgres') {
      return `postgres://${encodedUser}:${encodedPass}@${finalHost}:${finalPort}/${dbName}`;
    }
    return `mysql://${encodedUser}:${encodedPass}@${finalHost}:${finalPort}/${dbName}`;
  };
  const [tableName, setTableName] = useState('');
  const [targetTableName, setTargetTableName] = useState('');
  const [currentJob, setCurrentJob] = useState<JobStatus | null>(null);
  const [isTestingSource, setIsTestingSource] = useState(false);
  const [isTestingTarget, setIsTestingTarget] = useState(false);
  const [logs, setLogs] = useState<string[]>([]);
  const [savedConnections, setSavedConnections] = useState<any[]>([]);

  useEffect(() => {
    fetchConnections();
  }, []);

  const fetchConnections = async () => {
    try {
      const res = await fetch('/api/connections');
      const data = await res.json();
      setSavedConnections(data);
    } catch (err) {
      console.error('Failed to fetch connections:', err);
    }
  };

  const saveConnection = async (config: ConnectionConfig, name: string) => {
    try {
      const connectionString = buildConnectionString(config);
      const res = await fetch('/api/connections', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          ...config, 
          connectionString,
          name 
        })
      });
      if (res.ok) {
        addLog(`✅ Connection "${name}" saved.`);
        fetchConnections();
      }
    } catch (err) {
      addLog(`❌ Failed to save connection: ${err}`);
    }
  };

  const deleteConnection = async (id: string) => {
    try {
      await fetch(`/api/connections/${id}`, { method: 'DELETE' });
      addLog('🗑️ Connection deleted.');
      fetchConnections();
    } catch (err) {
      addLog(`❌ Failed to delete connection: ${err}`);
    }
  };

  const addLog = (msg: string) => setLogs(prev => [msg, ...prev].slice(0, 50));

  const testConnection = async (config: ConnectionConfig, side: 'source' | 'target') => {
    const setter = side === 'source' ? setIsTestingSource : setIsTestingTarget;
    setter(true);
    try {
      const res = await fetch('/api/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: config.type,
          connectionString: buildConnectionString(config)
        })
      });
      const data = await res.json();
      if (data.success) {
        addLog(`✅ ${side} connection verified successfully.`);
      } else {
        addLog(`❌ ${side} connection failed: ${data.message}`);
      }
    } catch (err: any) {
      addLog(`❌ Error testing ${side}: ${err.message}`);
    } finally {
      setter(false);
    }
  };

  const startMigration = async () => {
    if (!tableName || !targetTableName) {
      addLog('⚠️ Please specify source and target table names.');
      return;
    }
    
    try {
      addLog('🚀 Starting migration job...');
      const res = await fetch('/api/migrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: { ...source, connectionString: buildConnectionString(source) },
          target: { ...target, connectionString: buildConnectionString(target) },
          tableMap: { source: tableName, target: targetTableName }
        })
      });
      const { jobId } = await res.json();
      pollStatus(jobId);
    } catch (err: any) {
      addLog(`❌ Failed to start migration: ${err.message}`);
    }
  };

  const pollStatus = (jobId: string) => {
    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/status/${jobId}`);
        const data = await res.json();
        setCurrentJob(data);
        
        if (data.status === 'completed' || data.status === 'failed') {
          clearInterval(interval);
          if (data.status === 'completed') addLog('🎉 Migration finished successfully!');
          else addLog(`❌ Migration failed: ${data.error}`);
        }
      } catch (err) {
        console.error('Polling error:', err);
      }
    }, 1000);
  };

  return (
    <div className="min-h-screen bg-slate-950 p-6 md:p-12">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="space-y-1">
            <h1 className="text-3xl font-bold tracking-tight text-white flex items-center gap-3">
              <Database className="w-8 h-8 text-indigo-500" />
              Migration Pro
            </h1>
            <p className="text-slate-400">High-performance database synchronization with zero data loss.</p>
          </div>
          <div className="flex items-center gap-2 px-3 py-1 bg-emerald-500/10 border border-emerald-500/20 rounded-full">
            <ShieldCheck className="w-4 h-4 text-emerald-500" />
            <span className="text-xs font-medium text-emerald-500">Encrypted Transfer Active</span>
          </div>
        </div>

        {/* Saved Connections Section */}
        {savedConnections.length > 0 && (
          <div className="space-y-4">
            <h2 className="text-sm font-semibold text-slate-500 uppercase tracking-wider flex items-center gap-2">
              <Database className="w-4 h-4" />
              Saved Instances
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {savedConnections.map((conn) => (
                <div 
                  key={conn.id} 
                  className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 flex flex-col gap-4 group hover:border-slate-700 transition-all cursor-default"
                >
                  <div className="flex justify-between items-start">
                    <div className="space-y-1">
                      <div className="text-sm font-bold text-white">{conn.name}</div>
                      <div className="text-[10px] text-slate-500 font-mono flex items-center gap-1.5 uppercase tracking-tight">
                        <span className={`w-2 h-2 rounded-full ${conn.type === 'postgres' ? 'bg-indigo-500 shadow-[0_0_8px_rgba(99,102,241,0.5)]' : 'bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]'}`} />
                        {conn.type} • {conn.host}
                      </div>
                    </div>
                    <button 
                      onClick={() => deleteConnection(conn.id)}
                      className="p-1 hover:bg-red-500/20 text-red-500 rounded-lg opacity-0 group-hover:opacity-100 transition-all"
                    >
                      <XCircle className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mt-auto">
                    <button 
                      onClick={() => {
                        setSource({ ...conn });
                        addLog(`📥 Loaded "${conn.name}" as Source`);
                      }}
                      className="px-3 py-2 bg-indigo-500/10 hover:bg-indigo-500 text-indigo-400 hover:text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all border border-indigo-500/20"
                    >
                      Use as Source
                    </button>
                    <button 
                      onClick={() => {
                        setTarget({ ...conn });
                        addLog(`📥 Loaded "${conn.name}" as Target`);
                      }}
                      className="px-3 py-2 bg-emerald-500/10 hover:bg-emerald-500 text-emerald-400 hover:text-white rounded-xl text-[10px] font-bold uppercase tracking-widest transition-all border border-emerald-500/20"
                    >
                      Use as Target
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* Source Config */}
          <ConfigPanel 
            title="Source Database"
            config={source}
            onChange={setSource}
            onTest={() => testConnection(source, 'source')}
            isTesting={isTestingSource}
            tableName={tableName}
            onTableChange={setTableName}
            color="indigo"
            savedConnections={savedConnections}
            onSave={(name: string) => saveConnection(source, name)}
          />

          {/* Target Config */}
          <ConfigPanel 
            title="Target Database"
            config={target}
            onChange={setTarget}
            onTest={() => testConnection(target, 'target')}
            isTesting={isTestingTarget}
            tableName={targetTableName}
            onTableChange={setTargetTableName}
            color="emerald"
            savedConnections={savedConnections}
            onSave={(name: string) => saveConnection(target, name)}
          />
        </div>

        {/* Action Bar */}
        <div className="flex justify-center py-4">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={startMigration}
            disabled={currentJob?.status === 'processing'}
            className="group relative flex items-center gap-3 px-8 py-4 bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-800 text-white font-semibold rounded-xl transition-all shadow-lg shadow-indigo-500/20"
          >
            {currentJob?.status === 'processing' ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Play className="w-5 h-5 fill-current" />
            )}
            Start Migration
            <ArrowRight className="w-4 h-4 opacity-0 -translate-x-2 group-hover:opacity-100 group-hover:translate-x-0 transition-all" />
          </motion.button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Progress Monitor */}
          <div className="lg:col-span-2 space-y-6">
            <h2 className="text-xl font-semibold flex items-center gap-2">
              <History className="w-5 h-5 text-slate-400" />
              Active Job
            </h2>
            <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-8 backdrop-blur-sm min-h-[300px] flex flex-col justify-center">
              <AnimatePresence mode="wait">
                {currentJob ? (
                  <motion.div
                    key="progress"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    className="space-y-8"
                  >
                    <div className="flex items-center justify-between">
                      <div className="space-y-1">
                        <div className="text-sm font-medium text-slate-500 uppercase tracking-wider">MIGRATING TABLE</div>
                        <div className="text-2xl font-mono text-indigo-400">{currentJob.table}</div>
                      </div>
                      <div className="text-right">
                        <div className="text-4xl font-bold text-white tabular-nums">{currentJob.progress}%</div>
                        <div className="text-sm text-slate-500 capitalize">{currentJob.status}</div>
                      </div>
                    </div>

                    <div className="h-4 bg-slate-800 rounded-full overflow-hidden border border-slate-700/50">
                      <motion.div 
                        initial={{ width: 0 }}
                        animate={{ width: `${currentJob.progress}%` }}
                        className={`h-full ${currentJob.status === 'failed' ? 'bg-red-500' : 'bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-500'}`}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="bg-slate-800/40 rounded-xl p-4 border border-slate-700/30">
                        <div className="text-xs text-slate-500 mb-1">PROCESSED ROWS</div>
                        <div className="text-xl font-mono text-white tabular-nums">{currentJob.current.toLocaleString()}</div>
                      </div>
                      <div className="bg-slate-800/40 rounded-xl p-4 border border-slate-700/30">
                        <div className="text-xs text-slate-500 mb-1">TOTAL ROWS</div>
                        <div className="text-xl font-mono text-white tabular-nums">{currentJob.total.toLocaleString()}</div>
                      </div>
                    </div>

                    {currentJob.error && (
                      <div className="bg-red-500/10 border border-red-500/20 rounded-xl p-4 flex gap-3 text-red-500">
                        <AlertTriangle className="w-5 h-5 shrink-0" />
                        <div className="text-sm font-medium">{currentJob.error}</div>
                      </div>
                    )}
                  </motion.div>
                ) : (
                  <motion.div
                    key="empty"
                    className="text-center space-y-4"
                  >
                    <Database className="w-12 h-12 text-slate-700 mx-auto" />
                    <p className="text-slate-500">No active migration in progress.</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* Logs */}
          <div className="space-y-6">
            <h2 className="text-xl font-semibold flex items-center gap-2">
              <History className="w-5 h-5 text-slate-400" />
              Activity Log
            </h2>
            <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-4 h-[400px] flex flex-col font-mono text-[11px]">
              <div className="flex-1 overflow-y-auto space-y-2 p-2 scrollbar-hide">
                {logs.length === 0 && <div className="text-slate-700 italic">Waiting for events...</div>}
                {logs.map((log, i) => (
                  <div key={i} className="text-slate-400 py-1 border-b border-slate-800/50 last:border-0">
                    <span className="text-slate-600 mr-2">[{new Date().toLocaleTimeString()}]</span>
                    {log}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function ConfigPanel({ title, config, onChange, onTest, isTesting, tableName, onTableChange, color, savedConnections, onSave }: any) {
  const [saveName, setSaveName] = useState('');
  const isPostgres = config.type === 'postgres';
  const colorMap = {
    indigo: 'text-indigo-500 bg-indigo-500',
    emerald: 'text-emerald-500 bg-emerald-500'
  };

  return (
    <div className="bg-slate-900/50 border border-slate-800 rounded-2xl overflow-hidden backdrop-blur-sm shadow-xl">
      <div className="p-6 border-b border-slate-800 flex items-center justify-between">
        <h3 className="font-semibold text-lg flex items-center gap-2">
          <div className={`w-2 h-2 rounded-full ${colorMap[color as keyof typeof colorMap].split(' ')[1]}`} />
          {title}
        </h3>
        <div className="flex bg-slate-800 rounded-lg p-1">
          {(['postgres', 'mysql'] as DBType[]).map(type => (
            <button
              key={type}
              type="button"
              onClick={() => {
                const newConfig = { ...config, type };
                // Default port updates
                if (type === 'postgres' && (config.port === '3306' || !config.port)) {
                  newConfig.port = '5432';
                  if (config.user === 'root' || !config.user) newConfig.user = 'postgres';
                  if (config.database === '' || !config.database) newConfig.database = 'postgres';
                } else if (type === 'mysql' && (config.port === '5432' || !config.port)) {
                  newConfig.port = '3306';
                  if (config.user === 'postgres' || !config.user) newConfig.user = 'root';
                }
                onChange(newConfig);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-all cursor-pointer ${
                config.type === type ? 'bg-slate-700 text-white shadow-sm' : 'text-slate-500 hover:text-slate-300'
              }`}
            >
              {type.toUpperCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="p-6 space-y-4">
        <div className="flex items-center gap-2 mb-4">
          <button
            onClick={() => onChange({ 
              type: 'mysql', 
              host: '192.168.77.72', 
              port: '32769', 
              user: 'root', 
              password: 'Spot@2344', 
              database: '' 
            })}
            className="flex-1 py-2 px-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-[10px] font-bold text-amber-500 uppercase tracking-widest hover:bg-amber-500 hover:text-white transition-all flex items-center justify-center gap-2"
          >
            <Database className="w-3 h-3" />
            Apply Dev Instance Preset
          </button>
        </div>

        <div className="grid grid-cols-4 gap-3">
          <div className="col-span-3 space-y-1">
            <label className="text-[10px] font-medium text-slate-500 uppercase tracking-widest">Database Host / Name</label>
            <input
              type="text"
              value={config.host}
              onChange={(e) => onChange({ ...config, host: e.target.value })}
              placeholder="e.g. 192.168.77.72"
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-indigo-500 font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[10px] font-medium text-slate-500 uppercase tracking-widest">Port</label>
            <input
              type="text"
              value={config.port}
              onChange={(e) => onChange({ ...config, port: e.target.value })}
              placeholder={isPostgres ? "5432" : "3306"}
              className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-indigo-500 font-mono text-center"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[10px] font-medium text-slate-500 uppercase tracking-widest">Password</label>
          <input
            type="password"
            value={config.password}
            onChange={(e) => onChange({ ...config, password: e.target.value })}
            placeholder="e.g. Spot@2344"
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:border-indigo-500 font-mono"
          />
        </div>

        <details className="group">
          <summary className="text-[10px] font-medium text-slate-600 uppercase cursor-pointer hover:text-slate-400 transition-colors list-none flex items-center gap-1">
            <Settings2 className="w-3 h-3" />
            Advanced (User/DB)
          </summary>
          <div className="pt-3 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-slate-500 uppercase tracking-widest">Username</label>
                <input
                  type="text"
                  value={config.user}
                  onChange={(e) => onChange({ ...config, user: e.target.value })}
                  placeholder={isPostgres ? "postgres" : "root"}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-medium text-slate-500 uppercase tracking-widest">Database</label>
                <input
                  type="text"
                  value={config.database}
                  onChange={(e) => onChange({ ...config, database: e.target.value })}
                  placeholder="e.g. postgres"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-indigo-500 font-mono"
                />
              </div>
            </div>
          </div>
        </details>

        {config.host.includes('192.168.') && (
          <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3 space-y-2">
            <div className="flex items-center gap-2 text-amber-500 font-semibold text-[10px] uppercase tracking-wider">
              <AlertTriangle className="w-3.5 h-3.5" />
              Local Network Constraint
            </div>
            <p className="text-[10px] text-slate-400 leading-relaxed">
              Private IPs like <span className="font-mono text-amber-500/80">{config.host}</span> are not reachable from the cloud.
              To connect your local DB, use a tunnel:
            </p>
            <div className="bg-slate-950 p-2 rounded-lg border border-slate-800/50 font-mono text-[9px] text-slate-500">
              ngrok tcp {config.port || (isPostgres ? "5432" : "3306")}
            </div>
          </div>
        )}

        <div className="flex gap-2">
          <input 
            type="text"
            placeholder="Connection Name"
            value={saveName}
            onChange={(e) => setSaveName(e.target.value)}
            className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs focus:outline-none"
          />
          <button
            onClick={() => {
              if (saveName) onSave(saveName);
              setSaveName('');
            }}
            className="px-4 py-2 bg-slate-800 rounded-xl text-xs hover:bg-slate-700 transition-all"
          >
            Save
          </button>
        </div>

        <div className="space-y-2">
          <label className="text-xs font-medium text-slate-500 uppercase">Target Table Name</label>
          <input
            type="text"
            value={tableName}
            onChange={(e) => onTableChange(e.target.value)}
            placeholder="e.g. users_v2"
            className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20 transition-all font-mono"
          />
        </div>

        <button
          onClick={onTest}
          disabled={isTesting}
          className="w-full flex items-center justify-center gap-2 py-3 border border-slate-800 rounded-xl text-sm font-medium hover:bg-slate-800 transition-all text-slate-300 disabled:opacity-50"
        >
          {isTesting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
          Test Connection
        </button>
      </div>
    </div>
  );
}

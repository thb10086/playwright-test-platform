import { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { 
  ArrowLeft, Plus, Play, Edit, Trash2, Video, CheckCircle2, XCircle, Clock,
  FileCode2, X, PlayCircle, Loader2, RefreshCw, Eye, EyeOff,
  Settings, Variable, ListChecks, ChevronUp, ChevronDown, Save
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../utils/api';

export default function ProjectDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [project, setProject] = useState(null);
  const [scripts, setScripts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('scripts');
  const [showScriptModal, setShowScriptModal] = useState(false);
  const [editingScript, setEditingScript] = useState(null);
  const [batchRunning, setBatchRunning] = useState(false);
  const [selectedScripts, setSelectedScripts] = useState([]);
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [execConfig, setExecConfig] = useState({
    stepInterval: 500, timeout: 30000, retryCount: 0, headless: true
  });
  const [formData, setFormData] = useState({
    name: '', description: '', script_content: ''
  });
  // 项目设置
  const [settings, setSettings] = useState(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [envVars, setEnvVars] = useState({});
  const [newVarKey, setNewVarKey] = useState('');
  const [newVarVal, setNewVarVal] = useState('');
  const [preScriptId, setPreScriptId] = useState('');
  // 测试套件
  const [suites, setSuites] = useState([]);
  const [showSuiteModal, setShowSuiteModal] = useState(false);
  const [editingSuite, setEditingSuite] = useState(null);
  const [suiteForm, setSuiteForm] = useState({ name: '', description: '', script_ids: [], use_pre_script: true });
  const [suiteRunning, setSuiteRunning] = useState(null);

  useEffect(() => {
    fetchProjectData();
  }, [id]);

  // 打开批量执行弹窗
  const openBatchModal = () => {
    if (scripts.length === 0) {
      toast.error('没有可执行的脚本');
      return;
    }
    setSelectedScripts(scripts.map(s => s.id)); // 默认全选
    setShowBatchModal(true);
  };

  // 切换脚本选择
  const toggleScriptSelection = (scriptId) => {
    setSelectedScripts(prev => 
      prev.includes(scriptId) 
        ? prev.filter(id => id !== scriptId)
        : [...prev, scriptId]
    );
  };

  // 全选/取消全选
  const toggleSelectAll = () => {
    if (selectedScripts.length === scripts.length) {
      setSelectedScripts([]);
    } else {
      setSelectedScripts(scripts.map(s => s.id));
    }
  };

  // 批量执行选中的脚本
  const handleBatchRun = async () => {
    if (selectedScripts.length === 0) {
      toast.error('请选择要执行的脚本');
      return;
    }

    setBatchRunning(true);
    try {
      const data = await api.post('/api/executions/batch', {
        scriptIds: selectedScripts,
        headless: execConfig.headless,
        stepInterval: execConfig.stepInterval,
        timeout: execConfig.timeout,
        retryCount: execConfig.retryCount
      });
      toast.success(`批量执行已启动，共 ${data.executions.length} 个脚本`);
      setShowBatchModal(false);
      navigate('/executions');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setBatchRunning(false);
    }
  };

  const fetchProjectData = async () => {
    try {
      const [projectData, scriptsData] = await Promise.all([
        api.get(`/api/projects/${id}`),
        api.get(`/api/scripts/project/${id}`)
      ]);
      setProject(projectData);
      setScripts(scriptsData);
      // 加载设置和套件
      fetchSettings();
      fetchSuites();
    } catch (error) {
      toast.error(error.message);
      navigate('/projects');
    } finally {
      setLoading(false);
    }
  };

  const fetchSettings = async () => {
    try {
      const data = await api.get(`/api/settings/${id}`);
      setSettings(data);
      setEnvVars(data.environment_vars || {});
      setPreScriptId(data.pre_script_id || '');
    } catch (_) {}
  };

  const handleSaveSettings = async () => {
    setSettingsSaving(true);
    try {
      await api.put(`/api/settings/${id}`, {
        default_step_interval: settings?.default_step_interval ?? 500,
        default_timeout: settings?.default_timeout ?? 30000,
        default_retry_count: settings?.default_retry_count ?? 0,
        environment_vars: envVars,
        pre_script_id: preScriptId || null
      });
      toast.success('项目设置已保存');
      fetchSettings();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSettingsSaving(false);
    }
  };

  const addEnvVar = () => {
    if (!newVarKey.trim()) return;
    setEnvVars(prev => ({ ...prev, [newVarKey.trim()]: newVarVal }));
    setNewVarKey('');
    setNewVarVal('');
  };

  const removeEnvVar = (key) => {
    setEnvVars(prev => { const next = { ...prev }; delete next[key]; return next; });
  };

  const fetchSuites = async () => {
    try {
      const data = await api.get(`/api/suites/project/${id}`);
      setSuites(data);
    } catch (_) {}
  };

  const handleSubmitSuite = async (e) => {
    e.preventDefault();
    try {
      if (editingSuite) {
        await api.put(`/api/suites/${editingSuite.id}`, suiteForm);
      } else {
        await api.post('/api/suites', { ...suiteForm, project_id: id });
      }
      toast.success(editingSuite ? '套件已更新' : '套件已创建');
      setShowSuiteModal(false);
      setEditingSuite(null);
      setSuiteForm({ name: '', description: '', script_ids: [], use_pre_script: true });
      fetchSuites();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleDeleteSuite = async (suiteId) => {
    if (!confirm('确定要删除这个测试套件吗？')) return;
    try {
      await api.delete(`/api/suites/${suiteId}`);
      toast.success('套件已删除');
      fetchSuites();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleRunSuite = async (suiteId) => {
    setSuiteRunning(suiteId);
    try {
      const data = await api.post(`/api/suites/${suiteId}/run`, { headless: true });
      toast.success(`套件执行已启动，共 ${data.executions.length} 个脚本`);
      navigate('/executions');
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSuiteRunning(null);
    }
  };

  const openEditSuiteModal = (suite) => {
    setEditingSuite(suite);
    setSuiteForm({
      name: suite.name,
      description: suite.description || '',
      script_ids: suite.script_ids || [],
      use_pre_script: !!suite.use_pre_script
    });
    setShowSuiteModal(true);
  };

  const toggleSuiteScript = (scriptId) => {
    setSuiteForm(prev => ({
      ...prev,
      script_ids: prev.script_ids.includes(scriptId)
        ? prev.script_ids.filter(id => id !== scriptId)
        : [...prev.script_ids, scriptId]
    }));
  };

  const moveSuiteScript = (index, direction) => {
    setSuiteForm(prev => {
      const ids = [...prev.script_ids];
      const newIndex = index + direction;
      if (newIndex < 0 || newIndex >= ids.length) return prev;
      [ids[index], ids[newIndex]] = [ids[newIndex], ids[index]];
      return { ...prev, script_ids: ids };
    });
  };

  const handleSubmitScript = async (e) => {
    e.preventDefault();
    
    try {
      const body = editingScript ? formData : { ...formData, project_id: id };
      editingScript
        ? await api.put(`/api/scripts/${editingScript.id}`, body)
        : await api.post('/api/scripts', body);
      
      toast.success(editingScript ? '脚本已更新' : '脚本已创建');
      setShowScriptModal(false);
      setEditingScript(null);
      setFormData({ name: '', description: '', script_content: '' });
      fetchProjectData();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleDeleteScript = async (scriptId) => {
    if (!confirm('确定要删除这个脚本吗？相关的执行记录也将被删除。')) {
      return;
    }
    
    try {
      await api.delete(`/api/scripts/${scriptId}`);
      toast.success('脚本已删除');
      fetchProjectData();
    } catch (error) {
      toast.error('删除失败');
    }
  };

  const handleRunScript = async (scriptId, headless = true) => {
    try {
      const data = await api.post(`/api/executions/run/${scriptId}`, { headless });
      toast.success(headless ? '脚本开始静默执行' : '脚本开始可视化执行');
      navigate(`/executions/${data.executionId}`);
    } catch (error) {
      toast.error(error.message);
    }
  };

  const openEditScriptModal = (script) => {
    setEditingScript(script);
    setFormData({
      name: script.name,
      description: script.description || '',
      script_content: script.script_content
    });
    setShowScriptModal(true);
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'success':
        return <span className="status-success flex items-center gap-1"><CheckCircle2 size={12} />成功</span>;
      case 'failed':
        return <span className="status-failed flex items-center gap-1"><XCircle size={12} />失败</span>;
      case 'running':
        return <span className="status-running flex items-center gap-1"><Clock size={12} />运行中</span>;
      default:
        return <span className="status-pending flex items-center gap-1"><Clock size={12} />草稿</span>;
    }
  };

  const preScriptName = useMemo(() => {
    if (!preScriptId) return null;
    const s = scripts.find(s => s.id === preScriptId);
    return s ? s.name : null;
  }, [preScriptId, scripts]);

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center h-full">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-500">加载中...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8">
      <div className="mb-6">
        <Link to="/projects" className="flex items-center gap-2 text-gray-500 hover:text-gray-700 mb-4">
          <ArrowLeft size={18} />
          返回项目列表
        </Link>
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">{project.name}</h1>
            <p className="text-gray-500 mt-1">{project.description || '暂无描述'}</p>
            <p className="text-sm text-blue-600 mt-2">{project.base_url}</p>
          </div>
          <div className="flex gap-2">
            <Link to={`/recorder/${id}`} className="btn btn-success"><Video size={18} />录制脚本</Link>
            <button onClick={() => { setEditingScript(null); setFormData({ name: '', description: '', script_content: '' }); setShowScriptModal(true); }} className="btn btn-primary"><Plus size={18} />手动创建</button>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200 mb-6">
        {[
          { key: 'scripts', label: '测试脚本', icon: FileCode2, count: scripts.length },
          { key: 'suites', label: '测试套件', icon: ListChecks, count: suites.length },
          { key: 'settings', label: '项目设置', icon: Settings },
        ].map(tab => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-blue-600 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <tab.icon size={16} />
            {tab.label}
            {tab.count !== undefined && <span className="ml-1 bg-gray-100 text-gray-600 px-2 py-0.5 rounded-full text-xs">{tab.count}</span>}
          </button>
        ))}
      </div>

      {/* === Tab: Scripts === */}
      {activeTab === 'scripts' && (
        <>
          <div className="flex items-center justify-between mb-4">
            <p className="text-sm text-gray-500">
              {preScriptName && <span className="bg-amber-50 text-amber-700 px-2 py-1 rounded text-xs mr-2">前置脚本: {preScriptName}</span>}
              共 {scripts.length} 个脚本
            </p>
            <button onClick={openBatchModal} disabled={scripts.length === 0} className="btn btn-warning text-sm"><PlayCircle size={16} />批量执行</button>
          </div>

          {scripts.length === 0 ? (
            <div className="card text-center py-16">
              <FileCode2 size={48} className="mx-auto text-gray-300 mb-4" />
              <h3 className="text-lg font-medium text-gray-600">暂无测试脚本</h3>
              <p className="text-gray-400 mt-2">点击上方按钮录制或创建测试脚本</p>
            </div>
          ) : (
            <div className="space-y-4">
              {scripts.map((script) => (
                <div key={script.id} className="card hover:shadow-md transition-shadow">
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-3">
                        <h3 className="font-semibold text-lg">{script.name}</h3>
                        {getStatusBadge(script.last_status)}
                        {preScriptId === script.id && <span className="bg-amber-100 text-amber-700 text-xs px-2 py-0.5 rounded">前置脚本</span>}
                      </div>
                      <p className="text-sm text-gray-500 mt-1">{script.description || '暂无描述'}</p>
                      <div className="flex items-center gap-4 text-sm text-gray-400 mt-2">
                        <span>执行次数: {script.execution_count || 0}</span>
                        <span>更新时间: {new Date(script.updated_at).toLocaleString('zh-CN')}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="flex flex-col gap-1">
                        <button onClick={() => handleRunScript(script.id, true)} className="px-4 py-2 bg-green-500 text-white hover:bg-green-600 rounded-lg flex items-center gap-2 text-sm font-medium shadow-sm" title="静默执行"><EyeOff size={16} />静默执行</button>
                        <button onClick={() => handleRunScript(script.id, false)} className="px-4 py-2 bg-blue-500 text-white hover:bg-blue-600 rounded-lg flex items-center gap-2 text-sm font-medium shadow-sm" title="可视化执行"><Eye size={16} />可视执行</button>
                      </div>
                      <div className="flex items-center gap-2 border-l border-gray-200 pl-3">
                        <button onClick={() => navigate(`/recorder/${id}?rerecord=${script.id}`)} className="p-2 text-yellow-600 hover:bg-yellow-50 rounded-lg" title="重新录制"><RefreshCw size={18} /></button>
                        <Link to={`/scripts/${script.id}`} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg" title="编辑脚本"><Edit size={18} /></Link>
                        <button onClick={() => handleDeleteScript(script.id)} className="p-2 text-red-600 hover:bg-red-50 rounded-lg" title="删除脚本"><Trash2 size={18} /></button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* === Tab: Test Suites === */}
      {activeTab === 'suites' && (
        <>
          <div className="flex items-center justify-between mb-4">
            <p className="text-sm text-gray-500">共 {suites.length} 个测试套件</p>
            <button onClick={() => { setEditingSuite(null); setSuiteForm({ name: '', description: '', script_ids: [], use_pre_script: true }); setShowSuiteModal(true); }} className="btn btn-primary text-sm"><Plus size={16} />创建套件</button>
          </div>

          {suites.length === 0 ? (
            <div className="card text-center py-16">
              <ListChecks size={48} className="mx-auto text-gray-300 mb-4" />
              <h3 className="text-lg font-medium text-gray-600">暂无测试套件</h3>
              <p className="text-gray-400 mt-2">创建测试套件来组织和批量运行脚本</p>
            </div>
          ) : (
            <div className="space-y-4">
              {suites.map((suite) => (
                <div key={suite.id} className="card hover:shadow-md transition-shadow">
                  <div className="flex items-center justify-between">
                    <div className="flex-1">
                      <div className="flex items-center gap-3">
                        <h3 className="font-semibold text-lg">{suite.name}</h3>
                        <span className="bg-blue-50 text-blue-600 text-xs px-2 py-0.5 rounded">{(suite.script_ids || []).length} 个脚本</span>
                        {suite.use_pre_script && preScriptId && <span className="bg-amber-50 text-amber-600 text-xs px-2 py-0.5 rounded">含前置脚本</span>}
                      </div>
                      <p className="text-sm text-gray-500 mt-1">{suite.description || '暂无描述'}</p>
                      <div className="text-sm text-gray-400 mt-2">
                        脚本: {(suite.script_ids || []).map(sid => scripts.find(s => s.id === sid)?.name).filter(Boolean).join(' → ') || '无'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => handleRunSuite(suite.id)} disabled={suiteRunning === suite.id} className="px-4 py-2 bg-green-500 text-white hover:bg-green-600 rounded-lg flex items-center gap-2 text-sm font-medium shadow-sm">
                        {suiteRunning === suite.id ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                        执行套件
                      </button>
                      <button onClick={() => openEditSuiteModal(suite)} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg" title="编辑套件"><Edit size={18} /></button>
                      <button onClick={() => handleDeleteSuite(suite.id)} className="p-2 text-red-600 hover:bg-red-50 rounded-lg" title="删除套件"><Trash2 size={18} /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* === Tab: Settings === */}
      {activeTab === 'settings' && (
        <div className="space-y-6">
          {/* 前置脚本设置 */}
          <div className="card">
            <h3 className="text-lg font-semibold mb-1 flex items-center gap-2"><Play size={18} />前置脚本（登录优化）</h3>
            <p className="text-sm text-gray-500 mb-4">选择一个脚本作为前置脚本，执行其他脚本前会自动先执行它（例如登录操作），避免重复录制登录步骤。</p>
            <select
              className="input max-w-md"
              value={preScriptId}
              onChange={(e) => setPreScriptId(e.target.value)}
            >
              <option value="">不使用前置脚本</option>
              {scripts.map(s => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          {/* 环境变量 */}
          <div className="card">
            <h3 className="text-lg font-semibold mb-1 flex items-center gap-2"><Variable size={18} />环境变量</h3>
            <p className="text-sm text-gray-500 mb-4">定义项目级环境变量，在脚本中使用 <code className="bg-gray-100 px-1 rounded">{'{{变量名}}'}</code> 引用。适合存储账号、密码、API地址等。</p>

            {Object.keys(envVars).length > 0 && (
              <div className="border rounded-lg overflow-hidden mb-4">
                <table className="w-full text-sm">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium text-gray-600">变量名</th>
                      <th className="px-4 py-2 text-left font-medium text-gray-600">值</th>
                      <th className="px-4 py-2 w-16"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {Object.entries(envVars).map(([key, val]) => (
                      <tr key={key} className="hover:bg-gray-50">
                        <td className="px-4 py-2 font-mono text-blue-700">{key}</td>
                        <td className="px-4 py-2">
                          <input
                            type="text"
                            className="input py-1 text-sm"
                            value={val}
                            onChange={(e) => setEnvVars(prev => ({ ...prev, [key]: e.target.value }))}
                          />
                        </td>
                        <td className="px-4 py-2 text-center">
                          <button onClick={() => removeEnvVar(key)} className="text-red-500 hover:text-red-700"><Trash2 size={14} /></button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex gap-2 items-end">
              <div className="flex-1">
                <label className="label text-xs">变量名</label>
                <input type="text" className="input py-1.5 text-sm font-mono" value={newVarKey} onChange={(e) => setNewVarKey(e.target.value.replace(/\s/g, '_'))} placeholder="USERNAME" onKeyDown={(e) => e.key === 'Enter' && addEnvVar()} />
              </div>
              <div className="flex-1">
                <label className="label text-xs">值</label>
                <input type="text" className="input py-1.5 text-sm" value={newVarVal} onChange={(e) => setNewVarVal(e.target.value)} placeholder="testuser" onKeyDown={(e) => e.key === 'Enter' && addEnvVar()} />
              </div>
              <button onClick={addEnvVar} className="btn btn-secondary py-1.5 text-sm"><Plus size={14} />添加</button>
            </div>
          </div>

          {/* 保存按钮 */}
          <div className="flex justify-end">
            <button onClick={handleSaveSettings} disabled={settingsSaving} className="btn btn-primary">
              {settingsSaving ? <><Loader2 size={18} className="animate-spin" />保存中...</> : <><Save size={18} />保存设置</>}
            </button>
          </div>
        </div>
      )}

      {/* Script Modal */}
      {showScriptModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-2xl mx-4 max-h-[90vh] overflow-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-semibold">{editingScript ? '编辑脚本' : '创建脚本'}</h2>
              <button onClick={() => setShowScriptModal(false)} className="p-2 hover:bg-gray-100 rounded-lg"><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmitScript}>
              <div className="space-y-4">
                <div>
                  <label className="label">脚本名称 *</label>
                  <input type="text" className="input" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} placeholder="例如：登录流程测试" required />
                </div>
                <div>
                  <label className="label">脚本描述</label>
                  <input type="text" className="input" value={formData.description} onChange={(e) => setFormData({ ...formData, description: e.target.value })} placeholder="描述这个测试脚本的目标..." />
                </div>
                <div>
                  <label className="label">脚本内容 *</label>
                  <textarea className="input font-mono text-sm min-h-[300px]" value={formData.script_content} onChange={(e) => setFormData({ ...formData, script_content: e.target.value })} placeholder={`// Playwright 脚本\nawait page.goto('${project.base_url}');`} required />
                </div>
              </div>
              <div className="flex gap-3 mt-6">
                <button type="submit" className="btn btn-primary flex-1 justify-center">{editingScript ? '保存修改' : '创建脚本'}</button>
                <button type="button" onClick={() => setShowScriptModal(false)} className="btn btn-secondary">取消</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Suite Modal */}
      {showSuiteModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-2xl mx-4 max-h-[90vh] overflow-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-semibold">{editingSuite ? '编辑测试套件' : '创建测试套件'}</h2>
              <button onClick={() => setShowSuiteModal(false)} className="p-2 hover:bg-gray-100 rounded-lg"><X size={20} /></button>
            </div>
            <form onSubmit={handleSubmitSuite}>
              <div className="space-y-4">
                <div>
                  <label className="label">套件名称 *</label>
                  <input type="text" className="input" value={suiteForm.name} onChange={(e) => setSuiteForm({ ...suiteForm, name: e.target.value })} placeholder="例如：回归测试套件" required />
                </div>
                <div>
                  <label className="label">套件描述</label>
                  <input type="text" className="input" value={suiteForm.description} onChange={(e) => setSuiteForm({ ...suiteForm, description: e.target.value })} placeholder="描述套件用途..." />
                </div>
                <div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={suiteForm.use_pre_script} onChange={(e) => setSuiteForm({ ...suiteForm, use_pre_script: e.target.checked })} className="w-4 h-4 text-blue-600 rounded" />
                    <span className="text-sm">执行前先运行前置脚本{preScriptName ? `（${preScriptName}）` : ''}</span>
                  </label>
                </div>

                {/* 脚本选择和排序 */}
                <div>
                  <label className="label">选择脚本并排序（拖动可调整执行顺序）</label>
                  <div className="border rounded-lg divide-y max-h-60 overflow-auto">
                    {scripts.filter(s => s.id !== preScriptId).map(script => {
                      const isSelected = suiteForm.script_ids.includes(script.id);
                      const idx = suiteForm.script_ids.indexOf(script.id);
                      return (
                        <div key={script.id} className={`flex items-center gap-3 px-3 py-2 ${isSelected ? 'bg-blue-50' : 'hover:bg-gray-50'}`}>
                          <input type="checkbox" checked={isSelected} onChange={() => toggleSuiteScript(script.id)} className="w-4 h-4 text-blue-600 rounded" />
                          {isSelected && <span className="text-xs font-mono bg-blue-100 text-blue-700 w-6 h-6 flex items-center justify-center rounded">{idx + 1}</span>}
                          <span className="flex-1 text-sm font-medium">{script.name}</span>
                          {isSelected && (
                            <div className="flex gap-1">
                              <button type="button" onClick={() => moveSuiteScript(idx, -1)} disabled={idx === 0} className="p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-30"><ChevronUp size={14} /></button>
                              <button type="button" onClick={() => moveSuiteScript(idx, 1)} disabled={idx === suiteForm.script_ids.length - 1} className="p-0.5 text-gray-400 hover:text-gray-700 disabled:opacity-30"><ChevronDown size={14} /></button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">已选 {suiteForm.script_ids.length} 个脚本，执行时按编号顺序运行</p>
                </div>
              </div>
              <div className="flex gap-3 mt-6">
                <button type="submit" disabled={!suiteForm.name || suiteForm.script_ids.length === 0} className="btn btn-primary flex-1 justify-center">{editingSuite ? '保存修改' : '创建套件'}</button>
                <button type="button" onClick={() => setShowSuiteModal(false)} className="btn btn-secondary">取消</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Execution Modal */}
      {showBatchModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-2xl mx-4 max-h-[90vh] overflow-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-semibold">批量执行脚本</h2>
              <button onClick={() => setShowBatchModal(false)} className="p-2 hover:bg-gray-100 rounded-lg"><X size={20} /></button>
            </div>
            <div className="bg-gray-50 rounded-lg p-4 mb-6">
              <h3 className="font-medium mb-3">执行配置</h3>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="label">步骤间隔 (ms)</label>
                  <input type="number" className="input" value={execConfig.stepInterval} onChange={(e) => setExecConfig({ ...execConfig, stepInterval: parseInt(e.target.value) || 0 })} min="0" step="100" />
                </div>
                <div>
                  <label className="label">超时时间 (ms)</label>
                  <input type="number" className="input" value={execConfig.timeout} onChange={(e) => setExecConfig({ ...execConfig, timeout: parseInt(e.target.value) || 30000 })} min="1000" step="1000" />
                </div>
                <div>
                  <label className="label">失败重试次数</label>
                  <input type="number" className="input" value={execConfig.retryCount} onChange={(e) => setExecConfig({ ...execConfig, retryCount: parseInt(e.target.value) || 0 })} min="0" max="5" />
                </div>
                <div>
                  <label className="label">执行模式</label>
                  <select className="input" value={execConfig.headless ? 'headless' : 'visible'} onChange={(e) => setExecConfig({ ...execConfig, headless: e.target.value === 'headless' })}>
                    <option value="headless">静默执行（后台运行）</option>
                    <option value="visible">可视执行（显示浏览器）</option>
                  </select>
                </div>
              </div>
            </div>
            <div className="mb-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-medium">选择要执行的脚本</h3>
                <button onClick={toggleSelectAll} className="text-sm text-blue-600 hover:text-blue-800">{selectedScripts.length === scripts.length ? '取消全选' : '全选'}</button>
              </div>
              <div className="space-y-2 max-h-60 overflow-auto border rounded-lg p-2">
                {scripts.map((script) => (
                  <label key={script.id} className="flex items-center gap-3 p-2 hover:bg-gray-50 rounded cursor-pointer">
                    <input type="checkbox" checked={selectedScripts.includes(script.id)} onChange={() => toggleScriptSelection(script.id)} className="w-4 h-4 text-blue-600 rounded" />
                    <div className="flex-1">
                      <span className="font-medium">{script.name}</span>
                      {script.description && <p className="text-sm text-gray-500">{script.description}</p>}
                    </div>
                  </label>
                ))}
              </div>
              <p className="text-sm text-gray-500 mt-2">已选择 {selectedScripts.length} / {scripts.length} 个脚本</p>
            </div>
            <div className="flex gap-3">
              <button onClick={handleBatchRun} disabled={batchRunning || selectedScripts.length === 0} className="btn btn-primary flex-1 justify-center">
                {batchRunning ? <><Loader2 size={18} className="animate-spin" />执行中...</> : <><PlayCircle size={18} />开始执行 ({selectedScripts.length} 个脚本)</>}
              </button>
              <button onClick={() => setShowBatchModal(false)} className="btn btn-secondary">取消</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

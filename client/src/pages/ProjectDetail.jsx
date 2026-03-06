import { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { 
  ArrowLeft, Plus, Play, Edit, Trash2, Video, CheckCircle2, XCircle, Clock,
  FileCode2, X, PlayCircle, Loader2, RefreshCw, Eye, EyeOff,
  Settings, Variable, ListChecks, ChevronUp, ChevronDown, Save, FolderOpen, Upload,
  Globe, Users, UserPlus, Shield, Crown, Search, Download, FileUp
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
  // 测试文件
  const [testFiles, setTestFiles] = useState([]);
  const [uploading, setUploading] = useState(false);
  // 环境管理
  const [environments, setEnvironments] = useState([]);
  const [showEnvModal, setShowEnvModal] = useState(false);
  const [editingEnv, setEditingEnv] = useState(null);
  const [envForm, setEnvForm] = useState({ name: '', base_url: '', color: '#3b82f6', is_default: false, variables: {} });
  const [activeEnvId, setActiveEnvId] = useState('');
  // 成员管理
  const [members, setMembers] = useState([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [addingMember, setAddingMember] = useState(false);
  const [newMemberRole, setNewMemberRole] = useState('member');

  useEffect(() => {
    fetchProjectData();
    fetchTestFiles();
    fetchEnvironments();
    fetchMembers();
  }, [id]);

  const fetchTestFiles = async () => {
    try {
      const files = await api.get(`/api/testfiles/${id}`);
      setTestFiles(files);
    } catch (e) { /* ignore */ }
  };

  const handleUploadFiles = async (e) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      const formData = new FormData();
      for (let i = 0; i < files.length; i++) formData.append('files', files[i]);
      const token = localStorage.getItem('token');
      const res = await fetch(`/api/testfiles/${id}/upload`, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${token}` },
        body: formData
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      toast.success(data.message);
      fetchTestFiles();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleDeleteFile = async (filename) => {
    if (!confirm(`确定删除文件 "${filename}"？`)) return;
    try {
      await api.delete(`/api/testfiles/${id}/${encodeURIComponent(filename)}`);
      toast.success('文件已删除');
      fetchTestFiles();
    } catch (err) {
      toast.error(err.message);
    }
  };

  // === 环境管理 ===
  const fetchEnvironments = async () => {
    try {
      const data = await api.get(`/api/environments/${id}`);
      setEnvironments(data);
      const def = data.find(e => e.is_default);
      if (def) setActiveEnvId(def.id);
    } catch (_) {}
  };

  const handleSaveEnv = async (e) => {
    e.preventDefault();
    try {
      if (editingEnv) {
        await api.put(`/api/environments/${id}/${editingEnv.id}`, envForm);
        toast.success('环境已更新');
      } else {
        await api.post(`/api/environments/${id}`, envForm);
        toast.success('环境已创建');
      }
      setShowEnvModal(false);
      setEditingEnv(null);
      setEnvForm({ name: '', base_url: '', color: '#3b82f6', is_default: false, variables: {} });
      fetchEnvironments();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleDeleteEnv = async (envId) => {
    if (!confirm('确定删除该环境？')) return;
    try {
      await api.delete(`/api/environments/${id}/${envId}`);
      toast.success('环境已删除');
      if (activeEnvId === envId) setActiveEnvId('');
      fetchEnvironments();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const openEditEnvModal = (env) => {
    setEditingEnv(env);
    setEnvForm({ name: env.name, base_url: env.base_url, color: env.color || '#3b82f6', is_default: !!env.is_default, variables: env.variables || {} });
    setShowEnvModal(true);
  };

  // === 成员管理 ===
  const fetchMembers = async () => {
    try {
      const data = await api.get(`/api/members/${id}`);
      setMembers(data);
    } catch (_) {}
  };

  const handleSearchUsers = async (query) => {
    setMemberSearch(query);
    if (query.length < 1) { setSearchResults([]); return; }
    try {
      const data = await api.get(`/api/members/${id}/search/${encodeURIComponent(query)}`);
      setSearchResults(data);
    } catch (_) { setSearchResults([]); }
  };

  const handleAddMember = async (username) => {
    setAddingMember(true);
    try {
      const data = await api.post(`/api/members/${id}`, { username, role: newMemberRole });
      toast.success(data.message);
      setMemberSearch('');
      setSearchResults([]);
      fetchMembers();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setAddingMember(false);
    }
  };

  const handleUpdateMemberRole = async (memberId, role) => {
    try {
      await api.put(`/api/members/${id}/${memberId}`, { role });
      toast.success('角色已更新');
      fetchMembers();
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleRemoveMember = async (memberId, name) => {
    if (!confirm(`确定移除成员 ${name}？`)) return;
    try {
      await api.delete(`/api/members/${id}/${memberId}`);
      toast.success('成员已移除');
      fetchMembers();
    } catch (error) {
      toast.error(error.message);
    }
  };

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

  // ===== 导入导出 =====
  const handleExportAllScripts = async () => {
    try {
      const token = localStorage.getItem('token');
      const resp = await fetch(`/api/scripts/project/${id}/export`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!resp.ok) throw new Error('导出失败');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project?.name || 'project'}-scripts.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success(`已导出 ${scripts.length} 个脚本`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const handleImportScripts = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,.js';
    input.multiple = true;
    input.onchange = async (e) => {
      const files = Array.from(e.target.files);
      if (files.length === 0) return;
      
      let totalImported = 0;
      for (const file of files) {
        try {
          const text = await file.text();
          
          if (file.name.endsWith('.json')) {
            const data = JSON.parse(text);
            // 判断是项目级批量导出还是单个脚本
            if (data._format === 'playwright-test-platform-project-scripts' && data.scripts) {
              const resp = await api.post(`/api/scripts/project/${id}/import`, { scripts: data.scripts });
              totalImported += resp.scripts?.length || 0;
            } else if (data._format === 'playwright-test-platform-script' || data.script_content) {
              const resp = await api.post(`/api/scripts/project/${id}/import`, { script: data });
              totalImported += resp.scripts?.length || 0;
            } else {
              toast.error(`${file.name}: 无法识别的JSON格式`);
            }
          } else if (file.name.endsWith('.js')) {
            // 纯 .js 文件导入
            const scriptName = file.name.replace('.js', '');
            const resp = await api.post(`/api/scripts/project/${id}/import`, {
              script: { name: scriptName, script_content: text }
            });
            totalImported += resp.scripts?.length || 0;
          }
        } catch (err) {
          toast.error(`导入 ${file.name} 失败: ${err.message}`);
        }
      }
      
      if (totalImported > 0) {
        toast.success(`成功导入 ${totalImported} 个脚本`);
        fetchProjectData();
      }
    };
    input.click();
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
          { key: 'testfiles', label: '测试文件', icon: FolderOpen, count: testFiles.length },
          { key: 'environments', label: '环境管理', icon: Globe, count: environments.length },
          { key: 'members', label: '成员管理', icon: Users, count: members.length },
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
            <div className="flex items-center gap-2">
              <button onClick={handleImportScripts} className="btn btn-secondary text-sm" title="导入脚本文件（.json 或 .js）"><FileUp size={16} />导入</button>
              <button onClick={handleExportAllScripts} disabled={scripts.length === 0} className="btn btn-secondary text-sm" title="导出所有脚本"><Download size={16} />导出全部</button>
              <button onClick={openBatchModal} disabled={scripts.length === 0} className="btn btn-warning text-sm"><PlayCircle size={16} />批量执行</button>
            </div>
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

      {/* === Tab: Test Files === */}
      {activeTab === 'testfiles' && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-sm text-gray-500">共 {testFiles.length} 个测试文件</p>
              <p className="text-xs text-gray-400 mt-1">上传测试用的文件（如Word、PDF等），脚本中使用 <code className="bg-gray-100 px-1 rounded">setInputFiles('文件名')</code> 引用，执行时自动解析为绝对路径。</p>
            </div>
            <label className={`btn btn-primary text-sm cursor-pointer ${uploading ? 'opacity-50' : ''}`}>
              {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
              {uploading ? '上传中...' : '上传文件'}
              <input type="file" multiple className="hidden" onChange={handleUploadFiles} disabled={uploading} />
            </label>
          </div>

          {testFiles.length === 0 ? (
            <div className="card text-center py-16">
              <FolderOpen size={48} className="mx-auto text-gray-300 mb-4" />
              <h3 className="text-lg font-medium text-gray-600">暂无测试文件</h3>
              <p className="text-gray-400 mt-2">上传测试需要用到的文件（如招标文件、图片等），脚本执行时会自动使用</p>
            </div>
          ) : (
            <div className="card">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">文件名</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">大小</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">脚本引用</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">更新时间</th>
                    <th className="px-4 py-3 w-16"></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {testFiles.map((file) => (
                    <tr key={file.name} className="hover:bg-gray-50">
                      <td className="px-4 py-3 font-medium">{file.name}</td>
                      <td className="px-4 py-3 text-gray-500">{(file.size / 1024).toFixed(1)} KB</td>
                      <td className="px-4 py-3">
                        <code className="text-xs bg-blue-50 text-blue-700 px-2 py-1 rounded font-mono">setInputFiles('{file.name}')</code>
                      </td>
                      <td className="px-4 py-3 text-gray-500">{new Date(file.updatedAt).toLocaleString('zh-CN')}</td>
                      <td className="px-4 py-3">
                        <button onClick={() => handleDeleteFile(file.name)} className="p-1.5 text-red-500 hover:bg-red-50 rounded" title="删除"><Trash2 size={16} /></button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4 text-sm text-blue-700">
            <p className="font-medium mb-2">使用说明</p>
            <p>1. 在此页面上传测试文件（如招标文件 <code className="bg-blue-100 px-1 rounded">怀化.docx</code>）</p>
            <p>2. 脚本中使用文件名即可：<code className="bg-blue-100 px-1 rounded">await page.locator('input[type=file]').setInputFiles('怀化.docx')</code></p>
            <p>3. 执行时系统自动将文件名解析为服务器上的绝对路径</p>
            <p className="mt-2 text-blue-600">提示：录制时如果录到了 click + setInputFiles 的冗余操作，在脚本编辑器中点击「智能优化」按钮自动修复。</p>
          </div>
        </div>
      )}

      {/* === Tab: Environments === */}
      {activeTab === 'environments' && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-sm text-gray-500">共 {environments.length} 个环境</p>
              <p className="text-xs text-gray-400 mt-1">配置不同的测试环境（如生产、测试、预发布），执行脚本时可快速切换，系统自动替换URL。</p>
            </div>
            <button onClick={() => { setEditingEnv(null); setEnvForm({ name: '', base_url: '', color: '#3b82f6', is_default: false, variables: {} }); setShowEnvModal(true); }} className="btn btn-primary text-sm">
              <Plus size={16} /> 添加环境
            </button>
          </div>

          {/* 当前选中环境指示器 */}
          {environments.length > 0 && (
            <div className="mb-4">
              <label className="text-xs font-medium text-gray-600 mb-2 block">当前执行环境（执行脚本时将使用该环境的URL）：</label>
              <div className="flex flex-wrap gap-2">
                <button
                  onClick={() => setActiveEnvId('')}
                  className={`px-4 py-2 rounded-lg border-2 text-sm font-medium transition-all ${
                    !activeEnvId ? 'border-gray-600 bg-gray-100 text-gray-800 shadow-sm' : 'border-gray-200 text-gray-500 hover:border-gray-300'
                  }`}
                >
                  默认（项目URL）
                </button>
                {environments.map(env => (
                  <button
                    key={env.id}
                    onClick={() => setActiveEnvId(env.id)}
                    className={`px-4 py-2 rounded-lg border-2 text-sm font-medium transition-all flex items-center gap-2 ${
                      activeEnvId === env.id ? 'shadow-sm' : 'hover:opacity-80'
                    }`}
                    style={{
                      borderColor: activeEnvId === env.id ? env.color : '#e5e7eb',
                      backgroundColor: activeEnvId === env.id ? env.color + '15' : 'white',
                      color: activeEnvId === env.id ? env.color : '#6b7280'
                    }}
                  >
                    <span className="w-3 h-3 rounded-full" style={{ backgroundColor: env.color }} />
                    {env.name}
                    {env.is_default ? <span className="text-xs opacity-60">（默认）</span> : null}
                  </button>
                ))}
              </div>
            </div>
          )}

          {environments.length === 0 ? (
            <div className="card text-center py-16">
              <Globe size={48} className="mx-auto text-gray-300 mb-4" />
              <h3 className="text-lg font-medium text-gray-600">暂未配置环境</h3>
              <p className="text-gray-400 mt-2 max-w-md mx-auto">
                添加测试环境和生产环境，执行脚本时可一键切换，无需修改脚本代码。
              </p>
              <button onClick={() => { setEditingEnv(null); setEnvForm({ name: '测试环境', base_url: project?.base_url || '', color: '#f59e0b', is_default: false, variables: {} }); setShowEnvModal(true); }} className="mt-4 btn btn-primary text-sm">
                <Plus size={16} /> 快速创建第一个环境
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {environments.map(env => (
                <div key={env.id} className="card hover:shadow-md transition-shadow">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 flex-1">
                      <div className="w-4 h-4 rounded-full flex-shrink-0" style={{ backgroundColor: env.color }} />
                      <div className="flex-1">
                        <div className="flex items-center gap-2">
                          <h3 className="font-semibold">{env.name}</h3>
                          {env.is_default && <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded">默认</span>}
                        </div>
                        <p className="text-sm text-blue-600 mt-0.5 font-mono">{env.base_url}</p>
                        {env.variables && Object.keys(env.variables).length > 0 && (
                          <p className="text-xs text-gray-400 mt-1">环境变量: {Object.keys(env.variables).join(', ')}</p>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => openEditEnvModal(env)} className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg" title="编辑"><Edit size={16} /></button>
                      <button onClick={() => handleDeleteEnv(env.id)} className="p-2 text-red-600 hover:bg-red-50 rounded-lg" title="删除"><Trash2 size={16} /></button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 bg-blue-50 border border-blue-200 rounded-lg p-4 text-sm text-blue-700">
            <p className="font-medium mb-2">使用说明</p>
            <p>1. 添加环境并填写对应的URL地址（如测试环境 <code className="bg-blue-100 px-1 rounded">http://test.example.com</code>）</p>
            <p>2. 在上方选择当前执行环境，或在脚本编辑器中执行时选择</p>
            <p>3. 执行脚本时，系统自动将脚本中的项目URL（<code className="bg-blue-100 px-1 rounded">{project?.base_url}</code>）替换为所选环境的URL</p>
            <p>4. 每个环境可配置独立的环境变量，会与项目全局变量合并（环境变量优先）</p>
          </div>
        </div>
      )}

      {/* === Tab: Members === */}
      {activeTab === 'members' && (
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <p className="text-sm text-gray-500">共 {members.length} 位成员</p>
              <p className="text-xs text-gray-400 mt-1">管理项目协作成员，被邀请的成员可以查看和操作项目中的脚本。</p>
            </div>
          </div>

          {/* 添加成员 */}
          <div className="card mb-4">
            <h3 className="text-sm font-semibold mb-3 flex items-center gap-2"><UserPlus size={16} /> 邀请新成员</h3>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <div className="flex items-center border rounded-lg bg-white overflow-hidden">
                  <Search size={16} className="ml-3 text-gray-400" />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => handleSearchUsers(e.target.value)}
                    placeholder="搜索用户名（输入已注册用户的用户名）"
                    className="flex-1 px-3 py-2 text-sm focus:outline-none"
                  />
                </div>
                {/* 搜索结果下拉 */}
                {searchResults.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-1 bg-white border rounded-lg shadow-lg z-10 max-h-48 overflow-auto">
                    {searchResults.map(user => (
                      <button
                        key={user.id}
                        onClick={() => handleAddMember(user.username)}
                        disabled={addingMember}
                        className="w-full text-left px-4 py-2.5 hover:bg-blue-50 flex items-center justify-between text-sm border-b last:border-b-0"
                      >
                        <div>
                          <span className="font-medium">{user.display_name || user.username}</span>
                          <span className="text-gray-400 ml-2">@{user.username}</span>
                        </div>
                        <span className="text-blue-600 text-xs">+ 添加</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <select value={newMemberRole} onChange={(e) => setNewMemberRole(e.target.value)} className="px-3 py-2 border rounded-lg text-sm bg-white">
                <option value="member">成员</option>
                <option value="admin">管理员</option>
                <option value="viewer">观察者</option>
              </select>
            </div>
            <div className="mt-3 text-xs text-gray-400 space-y-1">
              <p><strong>管理员</strong>：可管理脚本、执行测试、邀请成员</p>
              <p><strong>成员</strong>：可管理脚本、执行测试</p>
              <p><strong>观察者</strong>：只能查看项目和执行结果</p>
            </div>
          </div>

          {/* 成员列表 */}
          {members.length === 0 ? (
            <div className="card text-center py-12">
              <Users size={48} className="mx-auto text-gray-300 mb-4" />
              <h3 className="text-lg font-medium text-gray-600">暂无协作成员</h3>
              <p className="text-gray-400 mt-2">在上方搜索框中输入用户名来邀请成员加入项目</p>
            </div>
          ) : (
            <div className="card">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">成员</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">角色</th>
                    <th className="px-4 py-3 text-left font-medium text-gray-600">加入时间</th>
                    <th className="px-4 py-3 w-20"></th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {members.map(m => (
                    <tr key={m.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-sm font-medium">
                            {(m.display_name || m.username || '?')[0].toUpperCase()}
                          </div>
                          <div>
                            <p className="font-medium">{m.display_name || m.username}</p>
                            <p className="text-xs text-gray-400">@{m.username}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {m.is_owner ? (
                          <span className="inline-flex items-center gap-1 text-xs bg-amber-100 text-amber-700 px-2 py-1 rounded font-medium">
                            <Crown size={12} /> 拥有者
                          </span>
                        ) : (
                          <select
                            value={m.role}
                            onChange={(e) => handleUpdateMemberRole(m.id, e.target.value)}
                            className="text-xs border rounded px-2 py-1 bg-white"
                          >
                            <option value="admin">管理员</option>
                            <option value="member">成员</option>
                            <option value="viewer">观察者</option>
                          </select>
                        )}
                      </td>
                      <td className="px-4 py-3 text-gray-500">
                        {m.created_at ? new Date(m.created_at).toLocaleString('zh-CN') : '—'}
                      </td>
                      <td className="px-4 py-3">
                        {!m.is_owner && (
                          <button onClick={() => handleRemoveMember(m.id, m.display_name || m.username)} className="p-1.5 text-red-500 hover:bg-red-50 rounded" title="移除">
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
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

      {/* Environment Modal */}
      {showEnvModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-lg mx-4 max-h-[90vh] overflow-auto">
            <div className="flex items-center justify-between mb-6">
              <h2 className="text-xl font-semibold">{editingEnv ? '编辑环境' : '添加环境'}</h2>
              <button onClick={() => setShowEnvModal(false)} className="p-2 hover:bg-gray-100 rounded-lg"><X size={20} /></button>
            </div>
            <form onSubmit={handleSaveEnv}>
              <div className="space-y-4">
                <div>
                  <label className="label">环境名称 *</label>
                  <input type="text" className="input" value={envForm.name} onChange={(e) => setEnvForm({ ...envForm, name: e.target.value })} placeholder="例如：测试环境、预发布环境、生产环境" required />
                </div>
                <div>
                  <label className="label">环境地址 (Base URL) *</label>
                  <input type="text" className="input font-mono" value={envForm.base_url} onChange={(e) => setEnvForm({ ...envForm, base_url: e.target.value })} placeholder="https://test.example.com" required />
                  <p className="text-xs text-gray-400 mt-1">执行脚本时，会将脚本中的项目URL自动替换为此地址</p>
                </div>
                <div className="flex gap-4">
                  <div>
                    <label className="label">标记颜色</label>
                    <div className="flex gap-2 mt-1">
                      {['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899'].map(c => (
                        <button key={c} type="button" onClick={() => setEnvForm({ ...envForm, color: c })}
                          className={`w-8 h-8 rounded-full border-2 transition-all ${envForm.color === c ? 'border-gray-800 scale-110' : 'border-transparent hover:scale-105'}`}
                          style={{ backgroundColor: c }} />
                      ))}
                    </div>
                  </div>
                  <div className="flex items-end">
                    <label className="flex items-center gap-2 cursor-pointer pb-1">
                      <input type="checkbox" checked={envForm.is_default} onChange={(e) => setEnvForm({ ...envForm, is_default: e.target.checked })} className="w-4 h-4 text-blue-600 rounded" />
                      <span className="text-sm">设为默认环境</span>
                    </label>
                  </div>
                </div>
              </div>
              <div className="flex gap-3 mt-6">
                <button type="submit" className="btn btn-primary flex-1 justify-center">{editingEnv ? '保存修改' : '创建环境'}</button>
                <button type="button" onClick={() => setShowEnvModal(false)} className="btn btn-secondary">取消</button>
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

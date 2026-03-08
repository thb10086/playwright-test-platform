import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Save, Eye, EyeOff, Code, GitBranch, Loader2, Globe, Download } from 'lucide-react';
import toast from 'react-hot-toast';
import StepFlowEditor from '../components/StepFlowEditor';
import { api } from '../utils/api';

export default function ScriptEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [script, setScript] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [running, setRunning] = useState(false);
  const [content, setContent] = useState('');
  const [activeTab, setActiveTab] = useState('visual'); // 'code' | 'visual'
  const [config, setConfig] = useState({
    step_interval: 500,
    timeout: 30000,
    retry_count: 0
  });
  const [environments, setEnvironments] = useState([]);
  const [activeEnvId, setActiveEnvId] = useState('');
  const [useUserData, setUseUserData] = useState(false);

  useEffect(() => {
    fetchScript();
  }, [id]);

  const fetchScript = async () => {
    try {
      const data = await api.get(`/api/scripts/${id}`);
      setScript(data);
      setContent(data.script_content);
      setConfig({
        step_interval: data.step_interval || 500,
        timeout: data.timeout || 30000,
        retry_count: data.retry_count || 0
      });
      // 获取环境列表
      try {
        const envs = await api.get(`/api/environments/${data.project_id}`);
        setEnvironments(envs);
        const def = envs.find(e => e.is_default);
        if (def) setActiveEnvId(def.id);
      } catch (_) {}
    } catch (error) {
      toast.error(error.message);
      navigate('/projects');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await api.put(`/api/scripts/${id}`, {
        script_content: content,
        step_interval: config.step_interval,
        timeout: config.timeout,
        retry_count: config.retry_count
      });
      toast.success('脚本已保存');
      fetchScript();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  };

  const handleExportJSON = async () => {
    try {
      const token = localStorage.getItem('token');
      const resp = await fetch(`/api/scripts/${id}/export`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!resp.ok) throw new Error('导出失败');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${script?.name || 'script'}.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('脚本已导出为 JSON');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const handleExportJS = async () => {
    try {
      const token = localStorage.getItem('token');
      const resp = await fetch(`/api/scripts/${id}/export/js`, {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (!resp.ok) throw new Error('导出失败');
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${script?.name || 'script'}.js`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success('脚本已导出为 .js 文件');
    } catch (e) {
      toast.error(e.message);
    }
  };

  const handleRun = async (headless = true) => {
    await handleSave();
    
    setRunning(true);
    try {
      const data = await api.post(`/api/executions/run/${id}`, {
        headless,
        stepInterval: config.step_interval,
        timeout: config.timeout,
        retryCount: config.retry_count,
        environmentId: activeEnvId || undefined,
        useUserData
      });
      toast.success(headless ? '脚本开始静默执行' : '脚本开始可视化执行');
      navigate(`/executions/${data.executionId}`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setRunning(false);
    }
  };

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
    <div className="h-full flex flex-col bg-gray-100">
      {/* 顶部导航栏 */}
      <div className="bg-white border-b px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link 
              to={`/projects/${script.project_id}`} 
              className="flex items-center gap-2 text-gray-500 hover:text-gray-700"
            >
              <ArrowLeft size={18} />
              返回
            </Link>
            <div className="h-6 w-px bg-gray-300" />
            <div>
              <h1 className="text-lg font-bold text-gray-800">{script.name}</h1>
              <p className="text-sm text-gray-500">
                {script.project_name} · {script.base_url}
              </p>
            </div>
          </div>
          
          {/* 操作按钮 */}
          <div className="flex items-center gap-3">
            {/* 环境选择 */}
            {environments.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Globe size={14} className="text-gray-400" />
                <select
                  value={activeEnvId}
                  onChange={(e) => setActiveEnvId(e.target.value)}
                  className="text-sm border rounded-lg px-2 py-1.5 bg-white"
                  title="选择执行环境"
                >
                  <option value="">默认环境</option>
                  {environments.map(env => (
                    <option key={env.id} value={env.id}>{env.name} ({env.base_url})</option>
                  ))}
                </select>
              </div>
            )}
            <button 
              onClick={handleSave}
              disabled={saving}
              className="btn btn-secondary"
            >
              {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              {saving ? '保存中...' : '保存'}
            </button>
            {/* 导出下拉 */}
            <div className="relative group/export">
              <button className="btn btn-secondary" title="导出脚本">
                <Download size={18} />
                导出
              </button>
              <div className="absolute right-0 top-full mt-1 bg-white border border-gray-200 rounded-lg shadow-lg py-1 w-48 hidden group-hover/export:block z-50">
                <button onClick={handleExportJSON} className="w-full text-left px-4 py-2 text-sm hover:bg-gray-50">
                  导出为 JSON（含配置）
                </button>
                <button onClick={handleExportJS} className="w-full text-left px-4 py-2 text-sm hover:bg-gray-50">
                  导出为 .js 脚本
                </button>
              </div>
            </div>
            <div className="h-6 w-px bg-gray-300" />
            <label className="flex items-center gap-1.5 text-sm text-gray-600 cursor-pointer" title="使用持久化浏览器上下文，保留Cookie和登录状态">
              <input
                type="checkbox"
                checked={useUserData}
                onChange={(e) => setUseUserData(e.target.checked)}
                className="rounded border-gray-300"
              />
              保留登录态
            </label>
            <button 
              onClick={() => handleRun(true)}
              disabled={running}
              className="btn btn-success"
              title="静默执行（后台运行）"
            >
              {running ? <Loader2 size={18} className="animate-spin" /> : <EyeOff size={18} />}
              静默执行
            </button>
            <button 
              onClick={() => handleRun(false)}
              disabled={running}
              className="btn btn-primary"
              title="可视执行（显示浏览器窗口）"
            >
              <Eye size={18} />
              可视执行
            </button>
          </div>
        </div>
      </div>

      {/* Tab 切换栏 */}
      <div className="bg-white border-b px-6">
        <div className="flex gap-1">
          <button
            onClick={() => setActiveTab('visual')}
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'visual'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <GitBranch size={16} />
            执行流程
          </button>
          <button
            onClick={() => setActiveTab('code')}
            className={`px-4 py-3 text-sm font-medium border-b-2 transition-colors flex items-center gap-2 ${
              activeTab === 'code'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <Code size={16} />
            代码编辑
          </button>
        </div>
      </div>

      {/* 内容区域 */}
      <div className="flex-1 overflow-auto">
        {activeTab === 'visual' ? (
          <StepFlowEditor
            scriptContent={content}
            config={config}
            onConfigChange={setConfig}
            onContentChange={setContent}
            projectId={script?.project_id}
          />
        ) : (
          <div className="h-full flex flex-col">
            <div className="flex-1 p-6">
              <div className="h-full card p-0 overflow-hidden flex flex-col">
                <div className="bg-gray-800 text-gray-200 px-4 py-2 text-sm flex items-center justify-between">
                  <span>Playwright Script</span>
                  <span className="text-gray-400">JavaScript</span>
                </div>
                <textarea
                  className="flex-1 w-full p-4 font-mono text-sm bg-gray-900 text-gray-100 resize-none focus:outline-none"
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  spellCheck={false}
                  style={{ minHeight: '500px' }}
                />
              </div>
            </div>
            
            {/* 代码编辑提示 */}
            <div className="px-6 pb-6">
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-sm">
                <p className="font-medium text-amber-800 mb-2">提示：推荐使用"执行流程"标签页进行可视化配置</p>
                <p className="text-amber-700">
                  在执行流程中，您可以直观地查看每个步骤、设置步骤间隔和超时时间，以及使用预设模式快速配置。
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

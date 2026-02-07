import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Save, Eye, EyeOff, Code, GitBranch, Loader2 } from 'lucide-react';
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
  const [stepConfigs, setStepConfigs] = useState([]);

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

  const handleRun = async (headless = true) => {
    await handleSave();
    
    setRunning(true);
    try {
      const data = await api.post(`/api/executions/run/${id}`, {
        headless,
        stepInterval: config.step_interval,
        timeout: config.timeout,
        retryCount: config.retry_count
      });
      toast.success(headless ? '脚本开始静默执行' : '脚本开始可视化执行');
      navigate(`/executions/${data.executionId}`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setRunning(false);
    }
  };

  // 处理步骤配置变更
  const handleStepsChange = (steps) => {
    setStepConfigs(steps);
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
            <button 
              onClick={handleSave}
              disabled={saving}
              className="btn btn-secondary"
            >
              {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
              {saving ? '保存中...' : '保存'}
            </button>
            <div className="h-6 w-px bg-gray-300" />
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
            onStepsChange={handleStepsChange}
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

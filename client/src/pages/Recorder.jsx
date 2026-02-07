import { useState, useEffect } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useOutletContext } from 'react-router-dom';
import { 
  Video, 
  StopCircle, 
  Save, 
  Play,
  Globe,
  FolderKanban,
  Loader2,
  RefreshCw
} from 'lucide-react';
import toast from 'react-hot-toast';
import { api } from '../utils/api';

export default function Recorder() {
  const { projectId } = useParams();
  const [searchParams] = useSearchParams();
  const rerecordScriptId = searchParams.get('rerecord');
  const navigate = useNavigate();
  const { socket } = useOutletContext();
  
  const [projects, setProjects] = useState([]);
  const [selectedProject, setSelectedProject] = useState(projectId || '');
  const [url, setUrl] = useState('');
  const [recording, setRecording] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [scriptContent, setScriptContent] = useState('');
  const [scriptName, setScriptName] = useState('');
  const [saving, setSaving] = useState(false);
  const [isRerecord, setIsRerecord] = useState(false);
  const [rerecordInfo, setRerecordInfo] = useState(null);

  useEffect(() => {
    fetchProjects();
    if (rerecordScriptId) {
      fetchRerecordInfo();
    }
  }, [rerecordScriptId]);

  const fetchRerecordInfo = async () => {
    try {
      const data = await api.get(`/api/scripts/${rerecordScriptId}/rerecord`);
      setRerecordInfo(data);
      setIsRerecord(true);
      setScriptName(data.scriptName);
      setUrl(data.baseUrl);
      setSelectedProject(data.projectId);
    } catch (error) {
      console.error('获取重录信息失败:', error);
    }
  };

  useEffect(() => {
    if (selectedProject) {
      const project = projects.find(p => p.id === selectedProject);
      if (project) {
        setUrl(project.base_url);
      }
    }
  }, [selectedProject, projects]);

  // 轮询检查录制状态
  useEffect(() => {
    let pollInterval = null;
    
    if (recording && sessionId) {
      pollInterval = setInterval(async () => {
        try {
          const data = await api.get(`/api/recorder/status/${sessionId}`);
          if (data.status === 'completed') {
            setScriptContent(data.scriptContent || '');
            setRecording(false);
            toast.success('录制完成！');
            clearInterval(pollInterval);
          } else if (data.status === 'not_found') {
            try {
              const completedData = await api.get(`/api/recorder/completed/${sessionId}`);
              setScriptContent(completedData.scriptContent || '');
              setRecording(false);
              toast.success('录制完成！');
            } catch (_) { /* 录制会话已过期 */ }
            clearInterval(pollInterval);
          }
        } catch (error) {
          console.error('检查录制状态失败:', error);
        }
      }, 2000);
    }
    
    return () => {
      if (pollInterval) clearInterval(pollInterval);
    };
  }, [recording, sessionId]);

  useEffect(() => {
    if (socket) {
      const handleComplete = (data) => {
        if (data.sessionId === sessionId || !sessionId) {
          setScriptContent(data.scriptContent || '');
          setRecording(false);
          toast.success('录制完成！');
        }
      };

      socket.on('recording:complete', handleComplete);

      return () => {
        socket.off('recording:complete', handleComplete);
      };
    }
  }, [socket, sessionId]);

  const fetchProjects = async () => {
    try {
      const data = await api.get('/api/projects');
      setProjects(data);
      if (projectId) {
        setSelectedProject(projectId);
        const project = data.find(p => p.id === projectId);
        if (project) setUrl(project.base_url);
      }
    } catch (error) {
      toast.error('获取项目列表失败');
    }
  };

  const handleStartRecording = async () => {
    if (!url) {
      toast.error('请输入目标URL');
      return;
    }

    try {
      const data = await api.post('/api/recorder/start', { url, projectId: selectedProject });
      setSessionId(data.sessionId);
      setRecording(true);
      toast.success('录制已启动，请在打开的浏览器中操作');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleStopRecording = async () => {
    if (!sessionId) return;

    try {
      const data = await api.post(`/api/recorder/stop/${sessionId}`);
      setScriptContent(data.scriptContent || '');
      setRecording(false);
      setSessionId(null);
      toast.success('录制已停止');
    } catch (error) {
      toast.error(error.message);
    }
  };

  const handleSaveScript = async () => {
    if (!selectedProject) { toast.error('请选择一个项目'); return; }
    if (!scriptName.trim()) { toast.error('请输入脚本名称'); return; }
    if (!scriptContent || scriptContent.trim().length === 0) { toast.error('脚本内容为空'); return; }

    setSaving(true);
    try {
      if (isRerecord && rerecordScriptId) {
        await api.put(`/api/scripts/${rerecordScriptId}/content`, { script_content: scriptContent });
      } else {
        await api.post('/api/scripts', {
          project_id: selectedProject,
          name: scriptName.trim(),
          description: `从 ${url} 录制的脚本`,
          script_content: scriptContent
        });
      }

      toast.success(isRerecord ? '脚本已更新' : '脚本已保存');
      setScriptContent('');
      setScriptName('');
      setIsRerecord(false);
      setRerecordInfo(null);
      navigate(`/projects/${selectedProject}`);
    } catch (error) {
      toast.error(error.message || '保存脚本失败');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="p-8">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-800">录制测试脚本</h1>
        <p className="text-gray-500 mt-1">使用 Playwright Codegen 录制浏览器操作</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 录制控制 */}
        <div className="card">
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Video size={18} />
            录制设置
          </h2>

          <div className="space-y-4">
            <div>
              <label className="label flex items-center gap-2">
                <FolderKanban size={14} />
                选择项目
              </label>
              <select
                value={selectedProject}
                onChange={(e) => setSelectedProject(e.target.value)}
                className="input"
                disabled={recording}
              >
                <option value="">-- 选择项目 --</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label flex items-center gap-2">
                <Globe size={14} />
                目标 URL
              </label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="input"
                placeholder="https://example.com"
                disabled={recording}
              />
            </div>

            <div className="flex gap-3 pt-4">
              {!recording ? (
                <button
                  onClick={handleStartRecording}
                  className="btn btn-success flex-1 justify-center"
                  disabled={!url}
                >
                  <Video size={18} />
                  开始录制
                </button>
              ) : (
                <button
                  onClick={handleStopRecording}
                  className="btn btn-danger flex-1 justify-center"
                >
                  <StopCircle size={18} />
                  停止录制
                </button>
              )}
            </div>

            {recording && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 mt-4">
                <div className="flex items-center gap-2 text-blue-700">
                  <Loader2 size={18} className="animate-spin" />
                  <span className="font-medium">录制中...</span>
                </div>
                <p className="text-sm text-blue-600 mt-2">
                  请在打开的浏览器窗口中进行操作。完成后点击"停止录制"或关闭浏览器窗口。
                </p>
              </div>
            )}
          </div>
        </div>

        {/* 脚本预览和保存 */}
        <div className="card">
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Play size={18} />
            生成的脚本
          </h2>

          {scriptContent ? (
            <>
              <div className="mb-4">
                <label className="label">脚本名称</label>
                <input
                  type="text"
                  value={scriptName}
                  onChange={(e) => setScriptName(e.target.value)}
                  className="input"
                  placeholder="例如：登录流程测试"
                />
              </div>

              <div className="mb-4">
                <label className="label">脚本内容</label>
                <textarea
                  value={scriptContent}
                  onChange={(e) => setScriptContent(e.target.value)}
                  className="input font-mono text-sm h-64"
                  spellCheck={false}
                />
              </div>

              <button
                onClick={handleSaveScript}
                disabled={saving || !selectedProject || !scriptName}
                className="btn btn-primary w-full justify-center"
              >
                {saving ? (
                  <>
                    <Loader2 size={18} className="animate-spin" />
                    保存中...
                  </>
                ) : (
                  <>
                    <Save size={18} />
                    保存脚本
                  </>
                )}
              </button>
            </>
          ) : (
            <div className="text-center py-16 text-gray-400">
              <Video size={48} className="mx-auto mb-4 opacity-50" />
              <p>开始录制后，生成的脚本将显示在这里</p>
            </div>
          )}
        </div>
      </div>

      {/* 使用说明 */}
      <div className="card mt-6">
        <h2 className="text-lg font-semibold mb-4">使用说明</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="text-center">
            <div className="w-12 h-12 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-3">
              <span className="text-blue-600 font-bold">1</span>
            </div>
            <h3 className="font-medium mb-1">选择项目和URL</h3>
            <p className="text-sm text-gray-500">选择要录制脚本的项目，输入目标网站URL</p>
          </div>
          <div className="text-center">
            <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-3">
              <span className="text-green-600 font-bold">2</span>
            </div>
            <h3 className="font-medium mb-1">录制操作</h3>
            <p className="text-sm text-gray-500">点击开始录制，在打开的浏览器中进行操作</p>
          </div>
          <div className="text-center">
            <div className="w-12 h-12 bg-purple-100 rounded-full flex items-center justify-center mx-auto mb-3">
              <span className="text-purple-600 font-bold">3</span>
            </div>
            <h3 className="font-medium mb-1">保存脚本</h3>
            <p className="text-sm text-gray-500">停止录制后，命名并保存生成的测试脚本</p>
          </div>
        </div>
      </div>
    </div>
  );
}

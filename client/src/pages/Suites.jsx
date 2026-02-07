import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ListChecks, Play, FolderKanban, Loader2, RefreshCw } from 'lucide-react';
import { api } from '../utils/api';
import toast from 'react-hot-toast';

export default function Suites() {
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [suitesByProject, setSuitesByProject] = useState({});
  const [runningId, setRunningId] = useState(null);

  useEffect(() => { fetchData(); }, []);

  const fetchData = async () => {
    setLoading(true);
    try {
      const projectsData = await api.get('/api/projects');
      setProjects(projectsData);

      const allSuites = {};
      await Promise.all(
        projectsData.map(async (p) => {
          try {
            const suites = await api.get(`/api/suites/project/${p.id}`);
            if (suites.length > 0) allSuites[p.id] = suites;
          } catch (_) {}
        })
      );
      setSuitesByProject(allSuites);
    } catch (error) {
      toast.error('获取数据失败');
    } finally {
      setLoading(false);
    }
  };

  const handleRunSuite = async (suiteId) => {
    setRunningId(suiteId);
    try {
      const data = await api.post(`/api/suites/${suiteId}/run`, { headless: true });
      toast.success(`套件执行已启动，共 ${data.executions.length} 个脚本`);
    } catch (error) {
      toast.error(error.message);
    } finally {
      setRunningId(null);
    }
  };

  const totalSuites = Object.values(suitesByProject).reduce((sum, arr) => sum + arr.length, 0);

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
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">测试套件</h1>
          <p className="text-gray-500 mt-1">查看和运行所有项目的测试套件</p>
        </div>
        <button onClick={fetchData} className="btn btn-secondary"><RefreshCw size={18} />刷新</button>
      </div>

      {totalSuites === 0 ? (
        <div className="card text-center py-16">
          <ListChecks size={48} className="mx-auto text-gray-300 mb-4" />
          <h3 className="text-lg font-medium text-gray-600">暂无测试套件</h3>
          <p className="text-gray-400 mt-2">在项目详情页的"测试套件"标签中创建</p>
        </div>
      ) : (
        <div className="space-y-6">
          {projects.filter(p => suitesByProject[p.id]).map(project => (
            <div key={project.id}>
              <div className="flex items-center gap-2 mb-3">
                <FolderKanban size={16} className="text-gray-400" />
                <Link to={`/projects/${project.id}`} className="font-semibold text-gray-700 hover:text-blue-600">{project.name}</Link>
                <span className="text-xs text-gray-400">({suitesByProject[project.id].length} 个套件)</span>
              </div>
              <div className="space-y-3 ml-6">
                {suitesByProject[project.id].map(suite => (
                  <div key={suite.id} className="card hover:shadow-md transition-shadow">
                    <div className="flex items-center justify-between">
                      <div className="flex-1">
                        <div className="flex items-center gap-3">
                          <h3 className="font-semibold">{suite.name}</h3>
                          <span className="bg-blue-50 text-blue-600 text-xs px-2 py-0.5 rounded">{(suite.script_ids || []).length} 个脚本</span>
                          {suite.use_pre_script && <span className="bg-amber-50 text-amber-600 text-xs px-2 py-0.5 rounded">含前置脚本</span>}
                        </div>
                        {suite.description && <p className="text-sm text-gray-500 mt-1">{suite.description}</p>}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleRunSuite(suite.id)}
                          disabled={runningId === suite.id}
                          className="px-4 py-2 bg-green-500 text-white hover:bg-green-600 rounded-lg flex items-center gap-2 text-sm font-medium shadow-sm disabled:opacity-50"
                        >
                          {runningId === suite.id ? <Loader2 size={16} className="animate-spin" /> : <Play size={16} />}
                          执行
                        </button>
                        <Link to={`/projects/${project.id}`} className="btn btn-secondary text-sm py-2">管理</Link>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

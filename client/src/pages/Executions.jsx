import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Play,
  Eye,
  RefreshCw
} from 'lucide-react';
import { api } from '../utils/api';

export default function Executions() {
  const [executions, setExecutions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchExecutions();
  }, []);

  const fetchExecutions = async () => {
    setLoading(true);
    try {
      const data = await api.get('/api/executions/all/recent?limit=100');
      setExecutions(data);
    } catch (error) {
      console.error('获取执行记录失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'success':
        return <span className="status-success flex items-center gap-1"><CheckCircle2 size={12} />成功</span>;
      case 'failed':
        return <span className="status-failed flex items-center gap-1"><XCircle size={12} />失败</span>;
      case 'running':
        return <span className="status-running flex items-center gap-1 animate-pulse"><Clock size={12} />运行中</span>;
      default:
        return <span className="status-pending flex items-center gap-1"><Clock size={12} />待执行</span>;
    }
  };

  const formatDuration = (ms) => {
    if (!ms) return '-';
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    return `${(ms / 60000).toFixed(1)}m`;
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
    <div className="p-8">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">执行记录</h1>
          <p className="text-gray-500 mt-1">查看所有测试脚本的执行历史</p>
        </div>
        <button 
          onClick={fetchExecutions}
          className="btn btn-secondary"
        >
          <RefreshCw size={18} />
          刷新
        </button>
      </div>

      {executions.length === 0 ? (
        <div className="card text-center py-16">
          <Play size={48} className="mx-auto text-gray-300 mb-4" />
          <h3 className="text-lg font-medium text-gray-600">暂无执行记录</h3>
          <p className="text-gray-400 mt-2">运行测试脚本后，执行记录将显示在这里</p>
        </div>
      ) : (
        <div className="card overflow-hidden p-0">
          <table className="w-full">
            <thead className="bg-gray-50 border-b border-gray-200">
              <tr>
                <th className="px-6 py-4 text-left text-sm font-medium text-gray-600">脚本</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-gray-600">项目</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-gray-600">状态</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-gray-600">耗时</th>
                <th className="px-6 py-4 text-left text-sm font-medium text-gray-600">执行时间</th>
                <th className="px-6 py-4 text-right text-sm font-medium text-gray-600">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {executions.map((execution) => (
                <tr key={execution.id} className="hover:bg-gray-50">
                  <td className="px-6 py-4">
                    <span className="font-medium">{execution.script_name}</span>
                  </td>
                  <td className="px-6 py-4">
                    <Link 
                      to={`/projects/${execution.project_id}`}
                      className="text-blue-600 hover:underline"
                    >
                      {execution.project_name}
                    </Link>
                  </td>
                  <td className="px-6 py-4">
                    {getStatusBadge(execution.status)}
                  </td>
                  <td className="px-6 py-4 text-gray-600">
                    {formatDuration(execution.duration)}
                  </td>
                  <td className="px-6 py-4 text-gray-500 text-sm">
                    {new Date(execution.created_at).toLocaleString('zh-CN')}
                  </td>
                  <td className="px-6 py-4 text-right">
                    <Link 
                      to={`/executions/${execution.id}`}
                      className="btn btn-secondary text-sm py-1"
                    >
                      <Eye size={14} />
                      查看详情
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

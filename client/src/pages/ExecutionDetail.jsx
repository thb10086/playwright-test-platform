import { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useOutletContext } from 'react-router-dom';
import { 
  ArrowLeft, 
  CheckCircle2, 
  XCircle, 
  Clock,
  AlertTriangle,
  Image,
  Play,
  StopCircle
} from 'lucide-react';
import { api } from '../utils/api';

export default function ExecutionDetail() {
  const { id } = useParams();
  const { socket } = useOutletContext();
  const [execution, setExecution] = useState(null);
  const [loading, setLoading] = useState(true);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    fetchExecution();
    
    if (socket) {
      socket.on('execution:step', (data) => {
        if (data.executionId === id) {
          fetchExecution();
        }
      });
      
      socket.on('execution:complete', (data) => {
        if (data.executionId === id) {
          fetchExecution();
        }
      });
    }
    
    return () => {
      if (socket) {
        socket.off('execution:step');
        socket.off('execution:complete');
      }
    };
  }, [id, socket]);

  const fetchExecution = async () => {
    try {
      const data = await api.get(`/api/executions/${id}`);
      setExecution(data);
    } catch (error) {
      console.error('获取执行详情失败:', error);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case 'success':
        return <span className="status-success flex items-center gap-1"><CheckCircle2 size={14} />成功</span>;
      case 'failed':
        return <span className="status-failed flex items-center gap-1"><XCircle size={14} />失败</span>;
      case 'running':
        return <span className="status-running flex items-center gap-1 animate-pulse"><Clock size={14} />运行中</span>;
      case 'aborted':
        return <span className="status-failed flex items-center gap-1"><StopCircle size={14} />已中止</span>;
      default:
        return <span className="status-pending flex items-center gap-1"><Clock size={14} />待执行</span>;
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

  if (!execution) {
    return (
      <div className="p-8">
        <p className="text-gray-500">执行记录不存在</p>
      </div>
    );
  }

  return (
    <div className="p-8">
      <div className="mb-8">
        <Link to="/executions" className="flex items-center gap-2 text-gray-500 hover:text-gray-700 mb-4">
          <ArrowLeft size={18} />
          返回执行记录
        </Link>
        
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-bold text-gray-800">{execution.script_name}</h1>
              {getStatusBadge(execution.status)}
            </div>
            <p className="text-gray-500 mt-1">
              执行时间: {new Date(execution.created_at).toLocaleString('zh-CN')}
            </p>
            <p className="text-sm text-gray-400 mt-1">
              目标URL: {execution.base_url}
            </p>
          </div>
          <div className="text-right flex items-center gap-4">
            {execution.status === 'running' && (
              <button
                onClick={async () => {
                  setStopping(true);
                  try {
                    await api.post(`/api/executions/stop/${id}`);
                  } catch (e) { console.error(e); }
                  finally { setStopping(false); }
                }}
                disabled={stopping}
                className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white rounded-lg flex items-center gap-2 text-sm font-medium disabled:opacity-50"
              >
                <StopCircle size={16} />
                {stopping ? '中止中...' : '中止执行'}
              </button>
            )}
            <div>
              <p className="text-3xl font-bold text-gray-800">
                {formatDuration(execution.duration)}
              </p>
              <p className="text-sm text-gray-500">总耗时</p>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* 执行步骤 */}
        <div className="lg:col-span-2">
          <div className="card">
            <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
              <Play size={18} />
              执行步骤
            </h2>
            
            {execution.steps && execution.steps.length > 0 ? (
              <div className="space-y-3">
                {execution.steps.map((step, index) => (
                  <div 
                    key={step.id}
                    className={`p-4 rounded-lg border ${
                      step.status === 'success' ? 'border-green-200 bg-green-50' :
                      step.status === 'failed' ? 'border-red-200 bg-red-50' :
                      step.status === 'running' ? 'border-blue-200 bg-blue-50' :
                      'border-gray-200 bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <span className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                          step.status === 'success' ? 'bg-green-500 text-white' :
                          step.status === 'failed' ? 'bg-red-500 text-white' :
                          step.status === 'running' ? 'bg-blue-500 text-white animate-pulse' :
                          'bg-gray-300 text-gray-600'
                        }`}>
                          {index + 1}
                        </span>
                        <div>
                          <p className="font-medium">{step.action}</p>
                          {step.selector && (
                            <p className="text-sm text-gray-500 font-mono">{step.selector}</p>
                          )}
                          {step.value && (
                            <p className="text-sm text-gray-400">值: {step.value}</p>
                          )}
                        </div>
                      </div>
                      {getStatusBadge(step.status)}
                    </div>
                    
                    {step.error_message && (
                      <div className="mt-3 p-2 bg-red-100 rounded text-sm text-red-700">
                        <AlertTriangle size={14} className="inline mr-1" />
                        {step.error_message}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-gray-500 text-center py-8">暂无步骤数据</p>
            )}
          </div>
        </div>

        {/* 侧边信息 */}
        <div className="space-y-6">
          {/* 异常告警 */}
          {execution.alerts && execution.alerts.length > 0 && (
            <div className="card border-l-4 border-red-500">
              <h2 className="text-lg font-semibold mb-4 flex items-center gap-2 text-red-600">
                <AlertTriangle size={18} />
                异常告警 ({execution.alerts.length})
              </h2>
              <div className="space-y-3">
                {execution.alerts.map((alert) => (
                  <div key={alert.id} className="p-3 bg-red-50 rounded-lg">
                    <p className="text-sm text-red-700">{alert.message}</p>
                    <p className="text-xs text-red-400 mt-1">
                      {new Date(alert.created_at).toLocaleString('zh-CN')}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* 错误信息 */}
          {execution.error_message && (
            <div className="card border-l-4 border-red-500">
              <h2 className="text-lg font-semibold mb-2 text-red-600">错误信息</h2>
              <p className="text-sm text-red-700 bg-red-50 p-3 rounded-lg">
                {execution.error_message}
              </p>
            </div>
          )}

          {/* 执行信息 */}
          <div className="card">
            <h2 className="text-lg font-semibold mb-4">执行信息</h2>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">状态</span>
                {getStatusBadge(execution.status)}
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">开始时间</span>
                <span>{execution.start_time ? new Date(execution.start_time).toLocaleString('zh-CN') : '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">结束时间</span>
                <span>{execution.end_time ? new Date(execution.end_time).toLocaleString('zh-CN') : '-'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">总耗时</span>
                <span>{formatDuration(execution.duration)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">结果</span>
                <span className={execution.result === 'passed' ? 'text-green-600' : 'text-red-600'}>
                  {execution.result === 'passed' ? '通过' : execution.result === 'failed' ? '失败' : '-'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

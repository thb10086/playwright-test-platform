import { useState, useEffect, useMemo } from 'react';
import { 
  Clock, Timer, RotateCcw, MousePointer, Type, Navigation, 
  CheckCircle2, AlertCircle, Settings2, ChevronDown, ChevronRight,
  Zap, ArrowDown, Edit3, Copy, CheckSquare, Square, Sliders
} from 'lucide-react';

// 解析脚本内容为步骤数组
export function parseScriptToSteps(scriptContent) {
  if (!scriptContent) return [];
  
  const lines = scriptContent.split('\n');
  const steps = [];
  let stepNumber = 0;
  
  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine || trimmedLine.startsWith('//') || trimmedLine.startsWith('const ') || 
        trimmedLine.startsWith('await browser') || trimmedLine.startsWith('await context') ||
        trimmedLine === '})();' || trimmedLine.startsWith('(async') || trimmedLine === '{' || trimmedLine === '}') {
      continue;
    }
    
    // 解析await语句
    if (trimmedLine.startsWith('await ')) {
      stepNumber++;
      const step = parseStepLine(trimmedLine, stepNumber);
      if (step) {
        steps.push(step);
      }
    }
  }
  
  return steps;
}

// 解析单行步骤
function parseStepLine(line, stepNumber) {
  const step = {
    id: `step-${stepNumber}`,
    number: stepNumber,
    rawLine: line,
    action: 'unknown',
    target: '',
    value: '',
    description: '',
    interval: null, // null表示使用默认值
    timeout: null,  // null表示使用默认值
  };
  
  // 解析不同类型的操作
  if (line.includes('.goto(')) {
    step.action = 'navigate';
    const match = line.match(/\.goto\(['"]([^'"]+)['"]/);
    step.target = match ? match[1] : '';
    step.description = `导航到 ${step.target}`;
  } else if (line.includes('.click(')) {
    step.action = 'click';
    step.target = extractSelector(line);
    step.description = `点击 ${formatSelector(step.target)}`;
  } else if (line.includes('.fill(')) {
    step.action = 'fill';
    step.target = extractSelector(line);
    const valueMatch = line.match(/\.fill\([^,]+,\s*['"]([^'"]*)['"]\)/);
    step.value = valueMatch ? valueMatch[1] : '';
    step.description = `填写 ${formatSelector(step.target)}`;
  } else if (line.includes('.press(')) {
    step.action = 'press';
    step.target = extractSelector(line);
    const keyMatch = line.match(/\.press\(['"]([^'"]+)['"]\)/);
    step.value = keyMatch ? keyMatch[1] : '';
    step.description = `按键 ${step.value}`;
  } else if (line.includes('.check(') || line.includes('.uncheck(')) {
    step.action = line.includes('.check(') ? 'check' : 'uncheck';
    step.target = extractSelector(line);
    step.description = `${step.action === 'check' ? '勾选' : '取消勾选'} ${formatSelector(step.target)}`;
  } else if (line.includes('.selectOption(')) {
    step.action = 'select';
    step.target = extractSelector(line);
    step.description = `选择选项 ${formatSelector(step.target)}`;
  } else if (line.includes('.hover(')) {
    step.action = 'hover';
    step.target = extractSelector(line);
    step.description = `悬停 ${formatSelector(step.target)}`;
  } else if (line.includes('waitForTimeout')) {
    step.action = 'wait';
    const match = line.match(/waitForTimeout\((\d+)\)/);
    step.value = match ? match[1] : '1000';
    step.description = `等待 ${step.value}ms`;
  } else if (line.includes('waitForURL')) {
    step.action = 'waitUrl';
    const match = line.match(/waitForURL\(['"]([^'"]+)['"]/);
    step.target = match ? match[1] : '';
    step.description = `等待URL ${step.target}`;
  } else if (line.includes('waitForSelector')) {
    step.action = 'waitSelector';
    step.target = extractSelector(line);
    step.description = `等待元素 ${formatSelector(step.target)}`;
  } else {
    step.action = 'custom';
    step.description = line.substring(0, 50) + (line.length > 50 ? '...' : '');
  }
  
  return step;
}

// 提取选择器
function extractSelector(line) {
  // getByRole
  let match = line.match(/getByRole\(['"]([^'"]+)['"](?:,\s*\{\s*name:\s*['"]([^'"]+)['"]\s*\})?/);
  if (match) {
    return match[2] ? `role=${match[1]}[name="${match[2]}"]` : `role=${match[1]}`;
  }
  
  // getByText
  match = line.match(/getByText\(['"]([^'"]+)['"]/);
  if (match) return `text="${match[1]}"`;
  
  // getByPlaceholder
  match = line.match(/getByPlaceholder\(['"]([^'"]+)['"]/);
  if (match) return `placeholder="${match[1]}"`;
  
  // getByLabel
  match = line.match(/getByLabel\(['"]([^'"]+)['"]/);
  if (match) return `label="${match[1]}"`;
  
  // locator
  match = line.match(/locator\(['"]([^'"]+)['"]/);
  if (match) return match[1];
  
  // 普通选择器
  match = line.match(/\(['"]([^'"]+)['"]\)/);
  if (match) return match[1];
  
  return line;
}

// 格式化选择器显示
function formatSelector(selector) {
  if (selector.length > 40) {
    return selector.substring(0, 40) + '...';
  }
  return selector;
}

// 获取操作图标
function getActionIcon(action) {
  const icons = {
    navigate: Navigation,
    click: MousePointer,
    fill: Type,
    press: Type,
    check: CheckCircle2,
    uncheck: CheckCircle2,
    select: ChevronDown,
    hover: MousePointer,
    wait: Clock,
    waitUrl: Navigation,
    waitSelector: Clock,
    custom: Zap,
  };
  return icons[action] || Zap;
}

// 获取操作颜色
function getActionColor(action) {
  const colors = {
    navigate: 'bg-blue-500',
    click: 'bg-green-500',
    fill: 'bg-purple-500',
    press: 'bg-purple-400',
    check: 'bg-teal-500',
    uncheck: 'bg-teal-400',
    select: 'bg-orange-500',
    hover: 'bg-green-400',
    wait: 'bg-yellow-500',
    waitUrl: 'bg-blue-400',
    waitSelector: 'bg-yellow-400',
    custom: 'bg-gray-500',
  };
  return colors[action] || 'bg-gray-500';
}

// 步骤节点组件 - 直接显示配置输入框
function StepNode({ step, isLast, defaultInterval, defaultTimeout, onStepChange, selected, onSelect, showCode, onToggleCode }) {
  const Icon = getActionIcon(step.action);
  const colorClass = getActionColor(step.action);
  
  const effectiveInterval = step.interval !== null ? step.interval : defaultInterval;
  const effectiveTimeout = step.timeout !== null ? step.timeout : defaultTimeout;
  const hasCustomConfig = step.interval !== null || step.timeout !== null;
  
  return (
    <div className="relative">
      <div className="flex items-start gap-3">
        {/* 选择框和步骤图标 */}
        <div className="flex flex-col items-center">
          <div className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={selected}
              onChange={(e) => onSelect(step.id, e.target.checked)}
              className="w-4 h-4 text-blue-600 rounded cursor-pointer"
              onClick={(e) => e.stopPropagation()}
            />
            <div className={`w-10 h-10 rounded-full ${colorClass} text-white flex items-center justify-center shadow-md`}>
              <Icon size={18} />
            </div>
          </div>
          {!isLast && (
            <div className="w-0.5 bg-gray-300 flex-1 min-h-[40px] ml-6" />
          )}
        </div>
        
        {/* 步骤内容 - 直接显示配置 */}
        <div className="flex-1 pb-3">
          <div className={`bg-white border rounded-lg shadow-sm ${hasCustomConfig ? 'border-blue-300 ring-1 ring-blue-100' : ''}`}>
            {/* 步骤信息行 */}
            <div className="px-3 py-2 flex items-center justify-between border-b bg-gray-50 rounded-t-lg">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-gray-400 bg-gray-200 px-1.5 py-0.5 rounded">#{step.number}</span>
                <span className="font-medium text-gray-800 text-sm">{step.description}</span>
              </div>
              <button
                onClick={() => onToggleCode(step.id)}
                className="text-xs text-gray-500 hover:text-blue-600 flex items-center gap-1"
              >
                <Edit3 size={12} />
                {showCode ? '收起' : '代码'}
              </button>
            </div>
            
            {/* 配置输入行 - 始终显示 */}
            <div className="px-3 py-2 flex items-center gap-4">
              {/* 间隔配置 */}
              <div className="flex items-center gap-2">
                <label className="text-xs text-gray-500 whitespace-nowrap flex items-center gap-1">
                  <Clock size={12} />
                  间隔:
                </label>
                <input
                  type="number"
                  className={`w-20 px-2 py-1 text-xs border rounded ${step.interval !== null ? 'border-blue-400 bg-blue-50' : 'border-gray-300'}`}
                  placeholder={defaultInterval.toString()}
                  value={step.interval ?? ''}
                  onChange={(e) => onStepChange(step.id, 'interval', e.target.value ? parseInt(e.target.value) : null)}
                  min="0"
                  step="100"
                />
                <span className="text-xs text-gray-400">ms</span>
                {step.interval !== null && (
                  <button 
                    className="text-gray-400 hover:text-red-500"
                    onClick={() => onStepChange(step.id, 'interval', null)}
                    title="重置为默认值"
                  >
                    <RotateCcw size={12} />
                  </button>
                )}
              </div>
              
              <div className="w-px h-4 bg-gray-300" />
              
              {/* 超时配置 */}
              <div className="flex items-center gap-2">
                <label className="text-xs text-gray-500 whitespace-nowrap flex items-center gap-1">
                  <Timer size={12} />
                  超时:
                </label>
                <input
                  type="number"
                  className={`w-20 px-2 py-1 text-xs border rounded ${step.timeout !== null ? 'border-orange-400 bg-orange-50' : 'border-gray-300'}`}
                  placeholder={defaultTimeout.toString()}
                  value={step.timeout ?? ''}
                  onChange={(e) => onStepChange(step.id, 'timeout', e.target.value ? parseInt(e.target.value) : null)}
                  min="1000"
                  step="1000"
                />
                <span className="text-xs text-gray-400">ms</span>
                {step.timeout !== null && (
                  <button 
                    className="text-gray-400 hover:text-red-500"
                    onClick={() => onStepChange(step.id, 'timeout', null)}
                    title="重置为默认值"
                  >
                    <RotateCcw size={12} />
                  </button>
                )}
              </div>
              
              {/* 快捷设置 */}
              <div className="ml-auto flex items-center gap-1">
                <button
                  onClick={() => { onStepChange(step.id, 'interval', 0); }}
                  className="text-xs px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 rounded"
                  title="无间隔"
                >
                  0
                </button>
                <button
                  onClick={() => { onStepChange(step.id, 'interval', 500); }}
                  className="text-xs px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 rounded"
                  title="500ms间隔"
                >
                  0.5s
                </button>
                <button
                  onClick={() => { onStepChange(step.id, 'interval', 1000); }}
                  className="text-xs px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 rounded"
                  title="1秒间隔"
                >
                  1s
                </button>
                <button
                  onClick={() => { onStepChange(step.id, 'interval', 2000); }}
                  className="text-xs px-1.5 py-0.5 bg-gray-100 hover:bg-gray-200 rounded"
                  title="2秒间隔"
                >
                  2s
                </button>
              </div>
            </div>
            
            {/* 代码展示 */}
            {showCode && (
              <div className="px-3 py-2 border-t bg-gray-900 rounded-b-lg">
                <code className="text-xs text-green-400 block overflow-x-auto whitespace-pre">
                  {step.rawLine}
                </code>
              </div>
            )}
          </div>
          
          {/* 间隔指示器 */}
          {!isLast && (
            <div className="flex items-center gap-1 mt-1 ml-1">
              <ArrowDown size={14} className="text-gray-400" />
              <span className="text-xs text-gray-400">
                {effectiveInterval > 0 ? `等待 ${effectiveInterval}ms` : '立即执行'}
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// 默认配置面板
function DefaultConfigPanel({ config, onChange }) {
  return (
    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-lg p-4 mb-6">
      <div className="flex items-center gap-2 mb-4">
        <Settings2 size={18} className="text-blue-600" />
        <h3 className="font-medium text-blue-900">全局默认配置</h3>
        <span className="text-xs text-blue-600 bg-blue-100 px-2 py-0.5 rounded">
          未单独设置的步骤将使用此配置
        </span>
      </div>
      
      <div className="grid grid-cols-3 gap-4">
        <div>
          <label className="text-sm font-medium text-gray-700 mb-1 block flex items-center gap-1">
            <Clock size={14} />
            默认步骤间隔
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              className="input"
              value={config.step_interval}
              onChange={(e) => onChange({ ...config, step_interval: parseInt(e.target.value) || 0 })}
              min="0"
              step="100"
            />
            <span className="text-sm text-gray-500">ms</span>
          </div>
          <p className="text-xs text-gray-500 mt-1">每个步骤执行后的等待时间</p>
        </div>
        
        <div>
          <label className="text-sm font-medium text-gray-700 mb-1 block flex items-center gap-1">
            <Timer size={14} />
            默认超时时间
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              className="input"
              value={config.timeout}
              onChange={(e) => onChange({ ...config, timeout: parseInt(e.target.value) || 30000 })}
              min="1000"
              step="1000"
            />
            <span className="text-sm text-gray-500">ms</span>
          </div>
          <p className="text-xs text-gray-500 mt-1">等待元素的最大时间</p>
        </div>
        
        <div>
          <label className="text-sm font-medium text-gray-700 mb-1 block flex items-center gap-1">
            <RotateCcw size={14} />
            失败重试次数
          </label>
          <div className="flex items-center gap-2">
            <input
              type="number"
              className="input"
              value={config.retry_count}
              onChange={(e) => onChange({ ...config, retry_count: parseInt(e.target.value) || 0 })}
              min="0"
              max="5"
            />
            <span className="text-sm text-gray-500">次</span>
          </div>
          <p className="text-xs text-gray-500 mt-1">步骤失败时的重试次数</p>
        </div>
      </div>
      
      {/* 快捷预设 */}
      <div className="mt-4 pt-4 border-t border-blue-200">
        <span className="text-xs font-medium text-gray-600 mr-3">快捷预设：</span>
        <button 
          className="text-xs bg-white border px-2 py-1 rounded hover:bg-gray-50 mr-2"
          onClick={() => onChange({ step_interval: 0, timeout: 30000, retry_count: 0 })}
        >
          极速模式
        </button>
        <button 
          className="text-xs bg-white border px-2 py-1 rounded hover:bg-gray-50 mr-2"
          onClick={() => onChange({ step_interval: 500, timeout: 30000, retry_count: 1 })}
        >
          标准模式
        </button>
        <button 
          className="text-xs bg-white border px-2 py-1 rounded hover:bg-gray-50 mr-2"
          onClick={() => onChange({ step_interval: 1000, timeout: 60000, retry_count: 2 })}
        >
          稳定模式
        </button>
        <button 
          className="text-xs bg-white border px-2 py-1 rounded hover:bg-gray-50"
          onClick={() => onChange({ step_interval: 2000, timeout: 60000, retry_count: 3 })}
        >
          慢速调试
        </button>
      </div>
    </div>
  );
}

// 统计面板
function StatsPanel({ steps, config }) {
  const stats = useMemo(() => {
    const totalSteps = steps.length;
    const customIntervalCount = steps.filter(s => s.interval !== null).length;
    const customTimeoutCount = steps.filter(s => s.timeout !== null).length;
    
    // 估算总执行时间
    let estimatedTime = 0;
    steps.forEach((step, index) => {
      const timeout = step.timeout ?? config.timeout;
      const interval = step.interval ?? config.step_interval;
      estimatedTime += timeout * 0.1; // 假设平均用10%的超时时间
      if (index < steps.length - 1) {
        estimatedTime += interval;
      }
    });
    
    return { totalSteps, customIntervalCount, customTimeoutCount, estimatedTime };
  }, [steps, config]);
  
  return (
    <div className="grid grid-cols-4 gap-4 mb-6">
      <div className="bg-white border rounded-lg p-3 text-center">
        <div className="text-2xl font-bold text-blue-600">{stats.totalSteps}</div>
        <div className="text-xs text-gray-500">总步骤数</div>
      </div>
      <div className="bg-white border rounded-lg p-3 text-center">
        <div className="text-2xl font-bold text-green-600">{stats.customIntervalCount}</div>
        <div className="text-xs text-gray-500">自定义间隔</div>
      </div>
      <div className="bg-white border rounded-lg p-3 text-center">
        <div className="text-2xl font-bold text-orange-600">{stats.customTimeoutCount}</div>
        <div className="text-xs text-gray-500">自定义超时</div>
      </div>
      <div className="bg-white border rounded-lg p-3 text-center">
        <div className="text-2xl font-bold text-purple-600">~{Math.ceil(stats.estimatedTime / 1000)}s</div>
        <div className="text-xs text-gray-500">预估时长</div>
      </div>
    </div>
  );
}

// 批量操作工具栏
function BatchActionBar({ selectedCount, totalCount, onSelectAll, onClearSelection, onBatchApply }) {
  const [batchInterval, setBatchInterval] = useState('');
  const [batchTimeout, setBatchTimeout] = useState('');
  
  if (selectedCount === 0) return null;
  
  return (
    <div className="sticky top-0 z-10 bg-gradient-to-r from-blue-600 to-indigo-600 text-white rounded-lg p-3 mb-4 shadow-lg">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="font-medium">已选择 {selectedCount} / {totalCount} 个步骤</span>
          <button onClick={onSelectAll} className="text-sm underline hover:no-underline">
            {selectedCount === totalCount ? '取消全选' : '全选'}
          </button>
          <button onClick={onClearSelection} className="text-sm underline hover:no-underline">
            清除选择
          </button>
        </div>
        
        <div className="flex items-center gap-4">
          {/* 批量设置间隔 */}
          <div className="flex items-center gap-2">
            <label className="text-sm">间隔:</label>
            <input
              type="number"
              className="w-20 px-2 py-1 text-sm text-gray-800 rounded"
              placeholder="ms"
              value={batchInterval}
              onChange={(e) => setBatchInterval(e.target.value)}
              min="0"
            />
            <button
              onClick={() => { onBatchApply('interval', batchInterval ? parseInt(batchInterval) : null); setBatchInterval(''); }}
              className="text-xs bg-white/20 hover:bg-white/30 px-2 py-1 rounded"
            >
              应用
            </button>
          </div>
          
          {/* 批量设置超时 */}
          <div className="flex items-center gap-2">
            <label className="text-sm">超时:</label>
            <input
              type="number"
              className="w-20 px-2 py-1 text-sm text-gray-800 rounded"
              placeholder="ms"
              value={batchTimeout}
              onChange={(e) => setBatchTimeout(e.target.value)}
              min="1000"
            />
            <button
              onClick={() => { onBatchApply('timeout', batchTimeout ? parseInt(batchTimeout) : null); setBatchTimeout(''); }}
              className="text-xs bg-white/20 hover:bg-white/30 px-2 py-1 rounded"
            >
              应用
            </button>
          </div>
          
          {/* 快捷批量设置 */}
          <div className="flex items-center gap-1 border-l border-white/30 pl-3">
            <span className="text-xs mr-1">快捷:</span>
            <button onClick={() => onBatchApply('interval', 0)} className="text-xs bg-white/20 hover:bg-white/30 px-2 py-1 rounded">无间隔</button>
            <button onClick={() => onBatchApply('interval', 500)} className="text-xs bg-white/20 hover:bg-white/30 px-2 py-1 rounded">0.5s</button>
            <button onClick={() => onBatchApply('interval', 1000)} className="text-xs bg-white/20 hover:bg-white/30 px-2 py-1 rounded">1s</button>
            <button onClick={() => onBatchApply('interval', null)} className="text-xs bg-white/20 hover:bg-white/30 px-2 py-1 rounded">重置</button>
          </div>
        </div>
      </div>
    </div>
  );
}

// 主组件
export default function StepFlowEditor({ scriptContent, config, onConfigChange, onStepsChange }) {
  const [steps, setSteps] = useState([]);
  const [selectedSteps, setSelectedSteps] = useState(new Set());
  const [showCodeSteps, setShowCodeSteps] = useState(new Set());
  
  // 解析脚本内容
  useEffect(() => {
    const parsedSteps = parseScriptToSteps(scriptContent);
    setSteps(parsedSteps);
    setSelectedSteps(new Set());
    setShowCodeSteps(new Set());
  }, [scriptContent]);
  
  // 处理步骤配置变更
  const handleStepChange = (stepId, field, value) => {
    const newSteps = steps.map(step => 
      step.id === stepId ? { ...step, [field]: value } : step
    );
    setSteps(newSteps);
    if (onStepsChange) onStepsChange(newSteps);
  };
  
  // 选择/取消选择步骤
  const handleSelectStep = (stepId, selected) => {
    setSelectedSteps(prev => {
      const next = new Set(prev);
      if (selected) {
        next.add(stepId);
      } else {
        next.delete(stepId);
      }
      return next;
    });
  };
  
  // 全选/取消全选
  const handleSelectAll = () => {
    if (selectedSteps.size === steps.length) {
      setSelectedSteps(new Set());
    } else {
      setSelectedSteps(new Set(steps.map(s => s.id)));
    }
  };
  
  // 清除选择
  const handleClearSelection = () => {
    setSelectedSteps(new Set());
  };
  
  // 批量应用配置
  const handleBatchApply = (field, value) => {
    const newSteps = steps.map(step => 
      selectedSteps.has(step.id) ? { ...step, [field]: value } : step
    );
    setSteps(newSteps);
    if (onStepsChange) onStepsChange(newSteps);
  };
  
  // 切换代码显示
  const handleToggleCode = (stepId) => {
    setShowCodeSteps(prev => {
      const next = new Set(prev);
      if (next.has(stepId)) {
        next.delete(stepId);
      } else {
        next.add(stepId);
      }
      return next;
    });
  };
  
  // 批量设置所有步骤
  const applyToAllSteps = (field, value) => {
    const newSteps = steps.map(step => ({ ...step, [field]: value }));
    setSteps(newSteps);
    if (onStepsChange) onStepsChange(newSteps);
  };
  
  if (steps.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-gray-500">
        <AlertCircle size={48} className="mb-4 text-gray-300" />
        <p className="text-lg font-medium">暂无可解析的步骤</p>
        <p className="text-sm mt-2">请在"代码编辑"标签页中编写或录制脚本</p>
      </div>
    );
  }
  
  return (
    <div className="p-6">
      {/* 全局配置面板 */}
      <DefaultConfigPanel config={config} onChange={onConfigChange} />
      
      {/* 统计面板 */}
      <StatsPanel steps={steps} config={config} />
      
      {/* 批量操作工具栏 */}
      <BatchActionBar
        selectedCount={selectedSteps.size}
        totalCount={steps.length}
        onSelectAll={handleSelectAll}
        onClearSelection={handleClearSelection}
        onBatchApply={handleBatchApply}
      />
      
      {/* 工具栏 */}
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <h3 className="font-medium text-gray-700">执行步骤流程</h3>
          <span className="text-xs text-gray-500">（勾选步骤可批量设置）</span>
        </div>
        <div className="flex items-center gap-2">
          <button 
            className="text-sm text-blue-600 hover:text-blue-800"
            onClick={handleSelectAll}
          >
            {selectedSteps.size === steps.length ? '取消全选' : '全选'}
          </button>
          <span className="text-gray-300">|</span>
          <button 
            className="text-sm text-gray-600 hover:text-gray-800"
            onClick={() => applyToAllSteps('interval', null)}
          >
            重置所有间隔
          </button>
          <button 
            className="text-sm text-gray-600 hover:text-gray-800"
            onClick={() => applyToAllSteps('timeout', null)}
          >
            重置所有超时
          </button>
        </div>
      </div>
      
      {/* 步骤流程 */}
      <div className="bg-gray-50 rounded-lg p-4">
        {steps.map((step, index) => (
          <StepNode
            key={step.id}
            step={step}
            isLast={index === steps.length - 1}
            defaultInterval={config.step_interval}
            defaultTimeout={config.timeout}
            onStepChange={handleStepChange}
            selected={selectedSteps.has(step.id)}
            onSelect={handleSelectStep}
            showCode={showCodeSteps.has(step.id)}
            onToggleCode={handleToggleCode}
          />
        ))}
      </div>
      
      {/* 使用说明 */}
      <div className="mt-6 grid grid-cols-2 gap-4">
        <div className="p-4 bg-green-50 border border-green-200 rounded-lg">
          <h4 className="font-medium text-green-800 mb-2 flex items-center gap-2">
            <Sliders size={16} />
            单步配置
          </h4>
          <ul className="text-sm text-green-700 space-y-1">
            <li>• 直接在每个步骤卡片中修改间隔和超时</li>
            <li>• 使用快捷按钮(0/0.5s/1s/2s)快速设置</li>
            <li>• 蓝色边框表示已自定义配置</li>
            <li>• 点击重置按钮恢复默认值</li>
          </ul>
        </div>
        <div className="p-4 bg-purple-50 border border-purple-200 rounded-lg">
          <h4 className="font-medium text-purple-800 mb-2 flex items-center gap-2">
            <CheckSquare size={16} />
            批量配置
          </h4>
          <ul className="text-sm text-purple-700 space-y-1">
            <li>• 勾选多个步骤后，顶部显示批量操作栏</li>
            <li>• 输入数值后点击"应用"批量设置</li>
            <li>• 使用快捷按钮一键批量设置</li>
            <li>• 适用于流水线自动化测试配置</li>
          </ul>
        </div>
      </div>
    </div>
  );
}

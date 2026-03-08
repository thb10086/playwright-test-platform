import { useState, useEffect, useCallback, useRef } from 'react';
import { 
  Clock, Timer, RotateCcw, MousePointer, Type, Navigation, 
  AlertCircle, Settings2, ChevronDown, Plus, Trash2, GripVertical,
  Zap, ArrowDown, Edit3, Upload, Eye, Camera, ChevronUp,
  FileUp, Hand, Search, X, Copy, TextSearch, Info, Wand2, MousePointerClick
} from 'lucide-react';

// ==================== 步骤动作定义 ====================
const ACTION_DEFS = {
  navigate:     { label: '页面导航', icon: Navigation, color: 'bg-blue-500',   fields: ['target'], placeholder: { target: 'https://example.com' } },
  click:        { label: '点击元素', icon: MousePointer, color: 'bg-green-500', fields: ['selector'], placeholder: { selector: "page.getByRole('button', { name: '提交' })" } },
  fill:         { label: '填写文本', icon: Type, color: 'bg-purple-500',        fields: ['selector', 'value'], placeholder: { selector: "page.getByPlaceholder('请输入')", value: '文本内容' } },
  press:        { label: '按键操作', icon: Type, color: 'bg-purple-400',        fields: ['selector', 'value'], placeholder: { selector: "page.getByRole('textbox')", value: 'Enter' } },
  hover:        { label: '鼠标悬浮', icon: Hand, color: 'bg-cyan-500',          fields: ['selector'], placeholder: { selector: "page.getByText('菜单')" } },
  select:       { label: '下拉选择', icon: ChevronDown, color: 'bg-orange-500', fields: ['selector', 'value'], placeholder: { selector: "page.locator('select')", value: 'option_value' } },
  check:        { label: '勾选复选框', icon: Eye, color: 'bg-teal-500',         fields: ['selector'], placeholder: { selector: "page.getByLabel('同意协议')" } },
  uncheck:      { label: '取消勾选', icon: Eye, color: 'bg-teal-400',           fields: ['selector'], placeholder: { selector: "page.getByLabel('记住密码')" } },
  upload:       { label: '文件上传', icon: FileUp, color: 'bg-pink-500',        fields: ['selector', 'value'], placeholder: { selector: "page.locator('input[type=file]')", value: 'C:/test/file.pdf' } },
  screenshot:   { label: '页面截图', icon: Camera, color: 'bg-indigo-500',      fields: ['value'], placeholder: { value: 'screenshot.png' } },
  wait:         { label: '等待时间', icon: Clock, color: 'bg-yellow-500',        fields: ['value'], placeholder: { value: '1000' } },
  waitSelector: { label: '等待元素', icon: Search, color: 'bg-yellow-400',      fields: ['selector', 'waitState'], placeholder: { selector: "page.locator('.result-panel')", waitState: 'visible' } },
  waitForText:  { label: '等待文本', icon: TextSearch, color: 'bg-amber-500',   fields: ['value', 'waitTimeout'], placeholder: { value: '解析完成', waitTimeout: '30000' } },
  waitAndClick: { label: '等待并点击', icon: MousePointerClick, color: 'bg-emerald-500', fields: ['selector', 'waitTimeout'], placeholder: { selector: "page.getByRole('button', { name: '确认' })", waitTimeout: '30000' } },
  custom:       { label: '自定义代码', icon: Zap, color: 'bg-gray-500',         fields: ['rawCode'], placeholder: { rawCode: "await page.evaluate(() => window.scrollTo(0, 500));" } },
};

const ACTION_LIST = Object.entries(ACTION_DEFS).map(([key, def]) => ({ key, ...def }));

// ==================== 脚本解析器 (Script → Steps) ====================
export function parseScriptToSteps(scriptContent) {
  if (!scriptContent) return [];
  const lines = scriptContent.split('\n');
  const steps = [];
  const headerLines = [];
  const footerLines = [];
  let inBody = false;
  let bodyIndent = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!inBody) {
      headerLines.push(line);
      if (trimmed.startsWith('const page') || trimmed.startsWith('let page')) {
        inBody = true;
        bodyIndent = '  ';
      }
      continue;
    }

    if (trimmed === '})();' || trimmed === '});' || (trimmed === '}' && i === lines.length - 1) || trimmed.startsWith('await context.close') || trimmed.startsWith('await browser.close')) {
      footerLines.push(line);
      continue;
    }

    if (!trimmed || trimmed.startsWith('//')) continue;

    if (trimmed.startsWith('await ')) {
      const step = parseAwaitLine(trimmed, steps.length);
      if (step) { steps.push(step); continue; }
    }

    // 非 await 行作为 custom
    steps.push(makeStep(steps.length, 'custom', '', '', trimmed));
  }

  // 存储头尾用于代码生成
  steps._header = headerLines;
  steps._footer = footerLines;
  steps._bodyIndent = bodyIndent;
  return steps;
}

function makeStep(index, action, selector, value, rawCode, extra = {}) {
  return {
    id: `step-${Date.now()}-${index}-${Math.random().toString(36).substr(2, 5)}`,
    action,
    selector: selector || '',
    value: value || '',
    rawCode: rawCode || '',
    waitState: extra.waitState || '',
    waitTimeout: extra.waitTimeout || '',
  };
}

function parseAwaitLine(line, index) {
  if (line.includes('.goto(')) {
    const m = line.match(/\.goto\(['"]([^'"]+)['"]/);
    return makeStep(index, 'navigate', '', m ? m[1] : '', line);
  }
  if (line.includes('.fill(')) {
    const sel = extractFullSelector(line);
    const vm = line.match(/\.fill\(['"]([^'"]*)['"]\)/);
    return makeStep(index, 'fill', sel, vm ? vm[1] : '', line);
  }
  if (line.includes('.click(')) {
    return makeStep(index, 'click', extractFullSelector(line), '', line);
  }
  if (line.includes('.hover(')) {
    return makeStep(index, 'hover', extractFullSelector(line), '', line);
  }
  if (line.includes('.press(')) {
    const sel = extractFullSelector(line);
    const km = line.match(/\.press\(['"]([^'"]+)['"]\)/);
    return makeStep(index, 'press', sel, km ? km[1] : '', line);
  }
  if (line.includes('.check(') && !line.includes('.uncheck(')) {
    return makeStep(index, 'check', extractFullSelector(line), '', line);
  }
  if (line.includes('.uncheck(')) {
    return makeStep(index, 'uncheck', extractFullSelector(line), '', line);
  }
  if (line.includes('.selectOption(')) {
    const sel = extractFullSelector(line);
    const vm = line.match(/\.selectOption\(['"]([^'"]*)['"]\)/);
    return makeStep(index, 'select', sel, vm ? vm[1] : '', line);
  }
  if (line.includes('.setInputFiles(')) {
    const sel = extractFullSelector(line);
    const vm = line.match(/\.setInputFiles\(['"]([^'"]*)['"]\)/);
    return makeStep(index, 'upload', sel, vm ? vm[1] : '', line);
  }
  if (line.includes('.screenshot(')) {
    const vm = line.match(/path:\s*['"]([^'"]+)['"]/);
    return makeStep(index, 'screenshot', '', vm ? vm[1] : 'screenshot.png', line);
  }
  if (line.includes('waitForTimeout')) {
    const m = line.match(/waitForTimeout\((\d+)\)/);
    return makeStep(index, 'wait', '', m ? m[1] : '1000', line);
  }
  // 解析 waitAndClick: waitFor + click 在同一行（必须在 waitSelector 之前检测）
  if (line.includes('.waitFor(') && line.includes('.click(')) {
    const sel = extractFullSelector(line);
    const timeoutMatch = line.match(/timeout:\s*(\d+)/);
    return makeStep(index, 'waitAndClick', sel, '', line, { waitTimeout: timeoutMatch ? timeoutMatch[1] : '30000' });
  }
  if (line.includes('getByText') && line.includes('waitFor(')) {
    const textMatch = line.match(/getByText\(['"]([^'"]+)['"]/);
    const timeoutMatch = line.match(/timeout:\s*(\d+)/);
    return makeStep(index, 'waitForText', '', textMatch ? textMatch[1] : '', line, { waitTimeout: timeoutMatch ? timeoutMatch[1] : '30000' });
  }
  if (line.includes('waitForSelector') || line.includes('.waitFor(')) {
    // 提取 state 选项
    const stateMatch = line.match(/state:\s*['"]([^'"]+)['"]/);
    return makeStep(index, 'waitSelector', extractFullSelector(line), '', line, { waitState: stateMatch ? stateMatch[1] : 'visible' });
  }

  return makeStep(index, 'custom', '', '', line);
}

function extractFullSelector(line) {
  // 提取 page.xxx(...) 链式调用的选择器部分
  const m = line.match(/(page\.[^.]+(?:\.[^.]+)*?)\.(?:click|fill|hover|press|check|uncheck|selectOption|setInputFiles|waitForSelector|waitFor)\(/);
  if (m) return m[1];
  // fallback: 提取 page.locator/getBy 部分
  const m2 = line.match(/(page\.(?:locator|getBy\w+)\([^)]+\)(?:\.\w+\([^)]*\))*)/);
  if (m2) return m2[1];
  return '';
}

// ==================== 代码生成器 (Steps → Script) ====================
export function stepsToScript(steps, header, footer, indent) {
  const hdr = (header && header.length > 0) ? header : [
    "const { chromium } = require('playwright');",
    "",
    "(async () => {",
    "  const browser = await chromium.launch();",
    "  const context = await browser.newContext();",
    "  const page = await context.newPage();",
    ""
  ];
  const ftr = (footer && footer.length > 0) ? footer : [
    "",
    "  await context.close();",
    "  await browser.close();",
    "})();"
  ];
  const ind = indent || '  ';

  const body = steps.map(step => {
    const code = stepToCode(step);
    return ind + code;
  });

  return [...hdr, ...body, ...ftr].join('\n');
}

function stepToCode(step) {
  const s = step.selector || "page.locator('TODO')";
  const v = step.value || '';
  switch (step.action) {
    case 'navigate':    return `await page.goto('${v || step.selector || 'https://example.com'}');`;
    case 'click':       return `await ${s}.click();`;
    case 'fill':        return `await ${s}.fill('${v}');`;
    case 'press':       return `await ${s}.press('${v || 'Enter'}');`;
    case 'hover':       return `await ${s}.hover();`;
    case 'select':      return `await ${s}.selectOption('${v}');`;
    case 'check':       return `await ${s}.check();`;
    case 'uncheck':     return `await ${s}.uncheck();`;
    case 'upload':      return `await ${s}.setInputFiles('${v}');`;
    case 'screenshot':  return `await page.screenshot({ path: '${v || 'screenshot.png'}' });`;
    case 'wait':        return `await page.waitForTimeout(${parseInt(v) || 1000});`;
    case 'waitSelector':{
      const state = step.waitState || 'visible';
      const wt = step.waitTimeout ? `, timeout: ${step.waitTimeout}` : '';
      return `await ${s}.waitFor({ state: '${state}'${wt} });`;
    }
    case 'waitForText': {
      const wt = step.waitTimeout || '30000';
      return `await page.getByText('${v}').waitFor({ state: 'visible', timeout: ${wt} });`;
    }
    case 'waitAndClick': {
      const wt = step.waitTimeout || '30000';
      return `await ${s}.waitFor({ state: 'visible', timeout: ${wt} }); await ${s}.click();`;
    }
    case 'custom':      return step.rawCode || '// TODO';
    default:            return step.rawCode || '// unknown step';
  }
}

// ==================== 步骤节点组件 ====================
function StepNode({ step, index, total, onUpdate, onDelete, onMoveUp, onMoveDown, onDuplicate, onInsertBelow, dragHandlers, isDragging, isDragOver, dragOverPos, insertingBelow, onCancelInsert, onDoInsert, projectId, testFiles, autoEdit, onAutoEditDone }) {
  const [editing, setEditing] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const firstInputRef = useRef(null);
  const def = ACTION_DEFS[step.action] || ACTION_DEFS.custom;
  const Icon = def.icon;

  // 新插入的步骤自动进入编辑模式并聚焦输入框
  useEffect(() => {
    if (autoEdit) {
      setEditing(true);
      onAutoEditDone?.();
      setTimeout(() => {
        if (firstInputRef.current) firstInputRef.current.focus();
      }, 100);
    }
  }, [autoEdit]);

  const displayText = getStepDisplayText(step);

  return (
    <div className="relative group" {...dragHandlers}>
      {/* 拖拽放置上方指示线 */}
      {isDragOver && dragOverPos === 'top' && (
        <div className="absolute -top-1 left-0 right-0 h-0.5 bg-blue-500 z-10 rounded">
          <div className="absolute -left-1 -top-1 w-3 h-3 bg-blue-500 rounded-full" />
        </div>
      )}

      <div className={`flex items-start gap-2 ${isDragging ? 'opacity-30' : ''}`}>
        {/* 左侧：拖拽手柄 + 图标 + 连接线 */}
        <div className="flex flex-col items-center pt-1 w-12 flex-shrink-0">
          <div className="flex items-center gap-0.5">
            <div className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 p-0.5"
              data-drag-handle="true">
              <GripVertical size={14} />
            </div>
            <div className={`w-9 h-9 rounded-lg ${def.color} text-white flex items-center justify-center shadow-sm`}>
              <Icon size={16} />
            </div>
          </div>
          {index < total - 1 && (
            <div className="w-0.5 bg-gray-200 flex-1 min-h-[24px] ml-4 mt-1" />
          )}
        </div>

        {/* 右侧：步骤卡片 */}
        <div className="flex-1 mb-2">
          <div className={`bg-white border rounded-lg shadow-sm hover:shadow transition-shadow ${editing ? 'ring-2 ring-blue-300 border-blue-300' : 'border-gray-200'}`}>
            {/* 头部信息行 */}
            <div className="px-3 py-2 flex items-center justify-between bg-gray-50 rounded-t-lg border-b">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <span className="text-xs font-bold text-gray-400 bg-gray-200 px-1.5 py-0.5 rounded flex-shrink-0">#{index + 1}</span>
                <span className="text-xs font-medium text-white px-1.5 py-0.5 rounded flex-shrink-0" style={{ background: 'var(--action-bg)' }}>
                  <span className={`inline-block px-1.5 py-0.5 rounded text-xs font-medium ${def.color} text-white`}>{def.label}</span>
                </span>
                <span className="text-sm text-gray-700 truncate">{displayText}</span>
              </div>
              <div className="flex items-center gap-1 flex-shrink-0 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={() => setEditing(!editing)} className="p-1 hover:bg-blue-100 rounded text-gray-400 hover:text-blue-600" title="编辑">
                  <Edit3 size={13} />
                </button>
                <button onClick={() => setShowCode(!showCode)} className="p-1 hover:bg-gray-200 rounded text-gray-400 hover:text-gray-600" title="查看代码">
                  <Zap size={13} />
                </button>
                <button onClick={() => onDuplicate(index)} className="p-1 hover:bg-green-100 rounded text-gray-400 hover:text-green-600" title="复制">
                  <Copy size={13} />
                </button>
                <button onClick={() => onInsertBelow(index)} className="p-1 hover:bg-blue-100 rounded text-gray-400 hover:text-blue-600" title="在下方插入">
                  <Plus size={13} />
                </button>
                {index > 0 && <button onClick={() => onMoveUp(index)} className="p-1 hover:bg-gray-200 rounded text-gray-400 hover:text-gray-600" title="上移"><ChevronUp size={13} /></button>}
                {index < total - 1 && <button onClick={() => onMoveDown(index)} className="p-1 hover:bg-gray-200 rounded text-gray-400 hover:text-gray-600" title="下移"><ChevronDown size={13} /></button>}
                <button onClick={() => onDelete(index)} className="p-1 hover:bg-red-100 rounded text-gray-400 hover:text-red-600" title="删除">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>

            {/* 编辑面板 */}
            {editing && (
              <div className="px-3 py-3 space-y-2 border-b bg-blue-50/30">
                {/* 动作类型选择 */}
                <div className="flex items-center gap-2">
                  <label className="text-xs font-medium text-gray-600 w-16 flex-shrink-0">动作:</label>
                  <select
                    value={step.action}
                    onChange={(e) => onUpdate(index, { ...step, action: e.target.value, rawCode: '' })}
                    className="flex-1 px-2 py-1.5 text-sm border border-gray-300 rounded-md bg-white focus:ring-2 focus:ring-blue-300 focus:border-blue-300"
                  >
                    {ACTION_LIST.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
                  </select>
                </div>

                {/* 选择器输入 */}
                {(def.fields.includes('selector') || def.fields.includes('target')) && step.action !== 'custom' && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-gray-600 w-16 flex-shrink-0">
                      {step.action === 'navigate' ? 'URL:' : '选择器:'}
                    </label>
                    <input
                      ref={firstInputRef}
                      type="text"
                      value={step.action === 'navigate' ? (step.value || step.selector) : step.selector}
                      onChange={(e) => {
                        if (step.action === 'navigate') {
                          onUpdate(index, { ...step, value: e.target.value, selector: '' });
                        } else {
                          onUpdate(index, { ...step, selector: e.target.value });
                        }
                      }}
                      placeholder={def.placeholder?.selector || def.placeholder?.target || ''}
                      className="flex-1 px-2 py-1.5 text-sm font-mono border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-300 focus:border-blue-300"
                    />
                  </div>
                )}

                {/* 值输入 */}
                {def.fields.includes('value') && step.action !== 'navigate' && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-gray-600 w-16 flex-shrink-0">
                      {step.action === 'upload' ? '文件路径:' : step.action === 'wait' ? '毫秒:' : step.action === 'screenshot' ? '文件名:' : '值:'}
                    </label>
                    <input
                      type={step.action === 'wait' ? 'number' : 'text'}
                      value={step.value}
                      onChange={(e) => onUpdate(index, { ...step, value: e.target.value })}
                      placeholder={def.placeholder?.value || ''}
                      className="flex-1 px-2 py-1.5 text-sm font-mono border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-300 focus:border-blue-300"
                    />
                  </div>
                )}

                {/* 等待元素的状态选择 */}
                {step.action === 'waitSelector' && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-gray-600 w-16 flex-shrink-0">状态:</label>
                    <select
                      value={step.waitState || 'visible'}
                      onChange={(e) => onUpdate(index, { ...step, waitState: e.target.value })}
                      className="flex-1 px-2 py-1.5 text-sm border border-gray-300 rounded-md bg-white"
                    >
                      <option value="visible">visible - 元素可见</option>
                      <option value="attached">attached - 元素存在于DOM</option>
                      <option value="hidden">hidden - 元素隐藏/消失</option>
                      <option value="detached">detached - 元素从DOM移除</option>
                    </select>
                  </div>
                )}

                {/* 等待超时设置（waitSelector、waitForText、waitAndClick） */}
                {(step.action === 'waitSelector' || step.action === 'waitForText' || step.action === 'waitAndClick') && (
                  <div className="flex items-center gap-2">
                    <label className="text-xs font-medium text-gray-600 w-16 flex-shrink-0">超时:</label>
                    <input
                      type="number"
                      value={step.waitTimeout || ''}
                      onChange={(e) => onUpdate(index, { ...step, waitTimeout: e.target.value })}
                      placeholder="30000"
                      className="w-32 px-2 py-1.5 text-sm font-mono border border-gray-300 rounded-md"
                      min="1000" step="1000"
                    />
                    <span className="text-xs text-gray-400">ms</span>
                  </div>
                )}

                {/* 自定义代码 */}
                {step.action === 'custom' && (
                  <div className="flex items-start gap-2">
                    <label className="text-xs font-medium text-gray-600 w-16 flex-shrink-0 pt-2">代码:</label>
                    <textarea
                      value={step.rawCode}
                      onChange={(e) => onUpdate(index, { ...step, rawCode: e.target.value })}
                      placeholder={def.placeholder?.rawCode || ''}
                      rows={2}
                      className="flex-1 px-2 py-1.5 text-sm font-mono border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-300 focus:border-blue-300 resize-y"
                    />
                  </div>
                )}

                {/* 场景提示 */}
                {step.action === 'upload' && (
                  <div className="space-y-2">
                    {/* 测试文件快速选择 */}
                    {testFiles && testFiles.length > 0 && (
                      <div className="flex items-center gap-2">
                        <label className="text-xs font-medium text-gray-600 w-16 flex-shrink-0">快速选:</label>
                        <div className="flex-1 flex flex-wrap gap-1">
                          {testFiles.map(f => (
                            <button
                              key={f.name}
                              onClick={() => onUpdate(index, { ...step, value: f.name })}
                              className={`text-xs px-2 py-1 rounded border transition-colors ${
                                step.value === f.name
                                  ? 'bg-blue-100 border-blue-400 text-blue-700 font-medium'
                                  : 'bg-white border-gray-200 text-gray-600 hover:border-blue-300 hover:bg-blue-50'
                              }`}
                              title={`选择文件: ${f.name} (${(f.size/1024).toFixed(1)}KB)`}
                            >
                              {f.name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                      <Info size={14} className="text-amber-600 mt-0.5 flex-shrink-0" />
                      <div className="text-xs text-amber-700">
                        <p className="font-medium mb-1">文件上传提示</p>
                        <p>选择器指向 <code className="bg-amber-100 px-1 rounded">input[type=file]</code> 元素，文件路径填写已上传的测试文件名即可。</p>
                        {(!testFiles || testFiles.length === 0) && projectId && (
                          <p className="mt-1 text-amber-800">⚠ 尚未上传测试文件，请到项目详情 → <strong>测试文件</strong> Tab 上传。</p>
                        )}
                        <p className="mt-1">如需等待上传/解析完成后再操作，请在此步骤后面插入<strong>「等待文本」</strong>或<strong>「等待元素」</strong>步骤。</p>
                      </div>
                    </div>
                  </div>
                )}

                {step.action === 'waitForText' && (
                  <div className="flex items-start gap-2 bg-blue-50 border border-blue-200 rounded-md px-3 py-2">
                    <Info size={14} className="text-blue-600 mt-0.5 flex-shrink-0" />
                    <div className="text-xs text-blue-700">
                      <p>等待页面出现指定文本后才继续执行。适合：文件解析完成提示、加载结束标志等。</p>
                    </div>
                  </div>
                )}

                {step.action === 'waitSelector' && (
                  <div className="flex items-start gap-2 bg-blue-50 border border-blue-200 rounded-md px-3 py-2">
                    <Info size={14} className="text-blue-600 mt-0.5 flex-shrink-0" />
                    <div className="text-xs text-blue-700">
                      <p><strong>visible</strong>：等待元素出现并可见（最常用）。</p>
                      <p><strong>hidden</strong>：等待加载中遮罩消失。</p>
                      <p><strong>attached</strong>：元素在DOM中即可，不必可见。</p>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 代码预览 */}
            {showCode && (
              <div className="px-3 py-2 bg-gray-900 rounded-b-lg">
                <code className="text-xs text-green-400 block overflow-x-auto whitespace-pre font-mono">
                  {stepToCode(step)}
                </code>
              </div>
            )}
          </div>

          {/* 步骤间的"添加步骤"按钮或内联插入面板 */}
          {insertingBelow ? (
            <div className="my-2">
              <div className="bg-white border-2 border-dashed border-blue-300 rounded-lg p-3">
                <div className="flex items-center justify-between mb-2">
                  <h4 className="text-xs font-medium text-blue-700">在第 {index + 1} 步后插入新步骤</h4>
                  <button onClick={onCancelInsert} className="text-gray-400 hover:text-gray-600"><X size={14} /></button>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {ACTION_LIST.map(a => {
                    const AIcon = a.icon;
                    return (
                      <button
                        key={a.key}
                        onClick={() => onDoInsert(index, a.key)}
                        className="flex items-center gap-1.5 px-2 py-1.5 border rounded hover:bg-gray-50 hover:border-blue-300 transition-all text-left"
                      >
                        <div className={`w-5 h-5 rounded ${a.color} text-white flex items-center justify-center flex-shrink-0`}>
                          <AIcon size={10} />
                        </div>
                        <span className="text-xs text-gray-700">{a.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-center my-1 opacity-0 group-hover:opacity-100 transition-opacity">
              <button
                onClick={() => onInsertBelow(index)}
                className="flex items-center gap-1 text-xs text-blue-500 hover:text-blue-700 hover:bg-blue-50 px-2 py-0.5 rounded"
              >
                <Plus size={12} /> 插入步骤
              </button>
            </div>
          )}
        </div>
      </div>

      {/* 拖拽放置下方指示线 */}
      {isDragOver && dragOverPos === 'bottom' && (
        <div className="absolute -bottom-1 left-0 right-0 h-0.5 bg-blue-500 z-10 rounded">
          <div className="absolute -left-1 -top-1 w-3 h-3 bg-blue-500 rounded-full" />
        </div>
      )}
    </div>
  );
}

function getStepDisplayText(step) {
  const def = ACTION_DEFS[step.action];
  if (!def) return step.rawCode || '';
  switch (step.action) {
    case 'navigate': return step.value || step.selector || '';
    case 'click': case 'hover': case 'check': case 'uncheck':
      return truncate(step.selector, 60);
    case 'waitSelector': {
      const st = step.waitState ? `[${step.waitState}]` : '';
      return `${truncate(step.selector, 50)} ${st}`;
    }
    case 'waitForText': return `"${truncate(step.value, 40)}" (${step.waitTimeout || 30000}ms)`;
    case 'waitAndClick': return `${truncate(step.selector, 40)} → 等待出现后点击 (${step.waitTimeout || 30000}ms)`;
    case 'fill': return `${truncate(step.selector, 30)} = "${truncate(step.value, 20)}"`;
    case 'press': return `${truncate(step.selector, 30)} → ${step.value}`;
    case 'select': return `${truncate(step.selector, 30)} → ${step.value}`;
    case 'upload': return `${truncate(step.selector, 30)} ← ${step.value}`;
    case 'screenshot': return step.value || 'screenshot.png';
    case 'wait': return `${step.value || 1000}ms`;
    case 'custom': return truncate(step.rawCode, 60);
    default: return '';
  }
}

function truncate(str, len) {
  if (!str) return '';
  return str.length > len ? str.substring(0, len) + '...' : str;
}

// ==================== 脚本智能优化引擎 ====================
export function optimizeSteps(steps) {
  const result = [];
  const log = [];
  let i = 0;

  while (i < steps.length) {
    const curr = steps[i];
    const next = i + 1 < steps.length ? steps[i + 1] : null;

    // 模式1: click + setInputFiles 同一元素 → 删除click，保留upload
    if (curr.action === 'click' && next && next.action === 'upload' && sameSelector(curr.selector, next.selector)) {
      log.push(`优化: 移除文件上传前的冗余点击 (#${i + 1} click → #${i + 2} upload 同一元素)`);
      result.push(next);
      i += 2;
      continue;
    }

    // 模式2: click + fill 同一输入框 → 删除click，fill自带聚焦
    if (curr.action === 'click' && next && next.action === 'fill' && sameSelector(curr.selector, next.selector)) {
      log.push(`优化: 移除填写前的冗余点击 (#${i + 1} click → #${i + 2} fill 同一元素)`);
      result.push(next);
      i += 2;
      continue;
    }

    // 模式3: 连续两次click同一元素 → 去重
    if (curr.action === 'click' && next && next.action === 'click' && sameSelector(curr.selector, next.selector)) {
      log.push(`优化: 移除重复点击 (#${i + 1} 与 #${i + 2} 同一元素)`);
      result.push(next);
      i += 2;
      continue;
    }

    // 模式4: 连续fill同一输入框 → 只保留最后一次
    if (curr.action === 'fill' && next && next.action === 'fill' && sameSelector(curr.selector, next.selector)) {
      log.push(`优化: 移除重复填写 (#${i + 1} 被 #${i + 2} 覆盖，同一输入框)`);
      i++;
      continue;
    }

    // 模式5: 连续goto同一URL → 去重
    if (curr.action === 'navigate' && next && next.action === 'navigate' && curr.value === next.value) {
      log.push(`优化: 移除重复导航 (#${i + 1} 与 #${i + 2} 相同URL)`);
      i++;
      continue;
    }

    // 模式6: 极短等待(< 100ms) → 移除
    if (curr.action === 'wait' && parseInt(curr.value) < 100) {
      log.push(`优化: 移除无效等待 (#${i + 1} 仅 ${curr.value}ms)`);
      i++;
      continue;
    }

    result.push(curr);
    i++;
  }

  // 选择器健康检查（警告，不删除步骤）
  result.forEach((step, idx) => {
    const sel = step.selector || step.rawCode || '';
    // 检测含超长中文文本的选择器（可能是动态内容）
    const chineseMatch = sel.match(/name:\s*['"]([^'"]{15,})['"]/);
    if (chineseMatch && /[\u4e00-\u9fa5]{5,}/.test(chineseMatch[1])) {
      log.push(`⚠ 警告: 步骤 #${idx + 1} 选择器含长中文文本"${chineseMatch[1].substring(0, 15)}..."，可能不稳定`);
    }
    // 检测含数字ID的选择器
    if (/id=["'][^"']*\d{4,}[^"']*["']/.test(sel)) {
      log.push(`⚠ 警告: 步骤 #${idx + 1} 选择器含数字ID，可能是动态生成的`);
    }
  });

  // 为每个step重新生成id
  result.forEach((step, idx) => {
    step.id = `step-${Date.now()}-opt-${idx}-${Math.random().toString(36).substr(2, 5)}`;
  });

  return { steps: result, log };
}

function sameSelector(a, b) {
  if (!a || !b) return false;
  return a === b;
}

// ==================== 全局配置面板 ====================
function ConfigPanel({ config, onChange }) {
  return (
    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200 rounded-lg p-4 mb-4">
      <div className="flex items-center gap-2 mb-3">
        <Settings2 size={16} className="text-blue-600" />
        <h3 className="font-medium text-blue-900 text-sm">全局执行配置</h3>
      </div>
      <div className="flex items-center gap-6 flex-wrap">
        <div className="flex items-center gap-2">
          <label className="text-xs text-gray-600 flex items-center gap-1"><Clock size={12} />步骤间隔:</label>
          <input type="number" className="w-24 px-2 py-1 text-sm border rounded" value={config.step_interval}
            onChange={(e) => onChange({ ...config, step_interval: parseInt(e.target.value) || 0 })} min="0" step="100" />
          <span className="text-xs text-gray-400">ms</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-gray-600 flex items-center gap-1"><Timer size={12} />超时:</label>
          <input type="number" className="w-24 px-2 py-1 text-sm border rounded" value={config.timeout}
            onChange={(e) => onChange({ ...config, timeout: parseInt(e.target.value) || 30000 })} min="1000" step="1000" />
          <span className="text-xs text-gray-400">ms</span>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-gray-600 flex items-center gap-1"><RotateCcw size={12} />重试:</label>
          <input type="number" className="w-16 px-2 py-1 text-sm border rounded" value={config.retry_count}
            onChange={(e) => onChange({ ...config, retry_count: parseInt(e.target.value) || 0 })} min="0" max="5" />
          <span className="text-xs text-gray-400">次</span>
        </div>
        <div className="flex items-center gap-1 border-l pl-4">
          <span className="text-xs text-gray-500 mr-1">预设:</span>
          <button className="text-xs bg-white border px-2 py-1 rounded hover:bg-gray-50" onClick={() => onChange({ step_interval: 0, timeout: 30000, retry_count: 0 })}>极速</button>
          <button className="text-xs bg-white border px-2 py-1 rounded hover:bg-gray-50" onClick={() => onChange({ step_interval: 500, timeout: 30000, retry_count: 1 })}>标准</button>
          <button className="text-xs bg-white border px-2 py-1 rounded hover:bg-gray-50" onClick={() => onChange({ step_interval: 1000, timeout: 60000, retry_count: 2 })}>稳定</button>
          <button className="text-xs bg-white border px-2 py-1 rounded hover:bg-gray-50" onClick={() => onChange({ step_interval: 2000, timeout: 60000, retry_count: 3 })}>慢速</button>
        </div>
      </div>
    </div>
  );
}

// ==================== 添加步骤面板 ====================
function AddStepPanel({ onAdd, onClose }) {
  return (
    <div className="bg-white border-2 border-dashed border-blue-300 rounded-lg p-4 mb-4">
      <div className="flex items-center justify-between mb-3">
        <h4 className="text-sm font-medium text-blue-700">选择要添加的步骤类型</h4>
        {onClose && <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>}
      </div>
      <div className="grid grid-cols-4 gap-2">
        {ACTION_LIST.map(a => {
          const AIcon = a.icon;
          return (
            <button
              key={a.key}
              onClick={() => onAdd(a.key)}
              className="flex items-center gap-2 px-3 py-2 border rounded-lg hover:bg-gray-50 hover:border-blue-300 hover:shadow-sm transition-all text-left"
            >
              <div className={`w-7 h-7 rounded ${a.color} text-white flex items-center justify-center flex-shrink-0`}>
                <AIcon size={14} />
              </div>
              <span className="text-sm text-gray-700">{a.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ==================== 主组件 ====================
export default function StepFlowEditor({ scriptContent, config, onConfigChange, onContentChange, projectId }) {
  const [steps, setSteps] = useState([]);
  const [headerLines, setHeaderLines] = useState([]);
  const [footerLines, setFooterLines] = useState([]);
  const [bodyIndent, setBodyIndent] = useState('  ');
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [insertAtIndex, setInsertAtIndex] = useState(-1);
  const [newlyInsertedId, setNewlyInsertedId] = useState(null);
  const [dragState, setDragState] = useState({ dragging: -1, over: -1, pos: '' });
  const [optimizeLog, setOptimizeLog] = useState(null);
  const [testFiles, setTestFiles] = useState([]);
  const contentRef = useRef(scriptContent);
  const suppressSync = useRef(false);

  // 获取项目测试文件列表
  useEffect(() => {
    if (!projectId) return;
    const token = localStorage.getItem('token');
    fetch(`/api/testfiles/${projectId}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    })
      .then(r => r.ok ? r.json() : [])
      .then(files => setTestFiles(files))
      .catch(() => {});
  }, [projectId]);

  // 从脚本解析步骤（仅外部content变化时）
  useEffect(() => {
    if (suppressSync.current) { suppressSync.current = false; return; }
    const parsed = parseScriptToSteps(scriptContent);
    setSteps(parsed);
    setHeaderLines(parsed._header || []);
    setFooterLines(parsed._footer || []);
    setBodyIndent(parsed._bodyIndent || '  ');
    contentRef.current = scriptContent;
  }, [scriptContent]);

  // 步骤变更 → 生成代码 → 通知父组件
  const syncToParent = useCallback((newSteps) => {
    const code = stepsToScript(newSteps, headerLines, footerLines, bodyIndent);
    contentRef.current = code;
    suppressSync.current = true;
    if (onContentChange) onContentChange(code);
  }, [headerLines, footerLines, bodyIndent, onContentChange]);

  const updateStep = (index, newStep) => {
    const newSteps = [...steps];
    newSteps[index] = newStep;
    setSteps(newSteps);
    syncToParent(newSteps);
  };

  const deleteStep = (index) => {
    const newSteps = steps.filter((_, i) => i !== index);
    setSteps(newSteps);
    syncToParent(newSteps);
  };

  const moveStep = (from, to) => {
    if (to < 0 || to >= steps.length) return;
    const newSteps = [...steps];
    const [moved] = newSteps.splice(from, 1);
    newSteps.splice(to, 0, moved);
    setSteps(newSteps);
    syncToParent(newSteps);
  };

  const duplicateStep = (index) => {
    const original = steps[index];
    const newStep = { ...original, id: `step-${Date.now()}-dup-${Math.random().toString(36).substr(2, 5)}` };
    const newSteps = [...steps];
    newSteps.splice(index + 1, 0, newStep);
    setSteps(newSteps);
    syncToParent(newSteps);
  };

  const insertStep = (atIndex, action) => {
    const def = ACTION_DEFS[action];
    const newStep = makeStep(atIndex, action, '', '', '');
    const newSteps = [...steps];
    newSteps.splice(atIndex + 1, 0, newStep);
    setSteps(newSteps);
    syncToParent(newSteps);
    setInsertAtIndex(-1);
    setNewlyInsertedId(newStep.id);
  };

  const addStepAtEnd = (action) => {
    const def = ACTION_DEFS[action];
    const newStep = makeStep(steps.length, action, '', '', '');
    const newSteps = [...steps, newStep];
    setSteps(newSteps);
    syncToParent(newSteps);
    setShowAddPanel(false);
    setNewlyInsertedId(newStep.id);
  };

  const handleInsertBelow = (index) => {
    setInsertAtIndex(index);
  };

  const handleCancelInsert = () => {
    setInsertAtIndex(-1);
  };

  // 智能优化
  const handleOptimize = () => {
    const { steps: optimized, log } = optimizeSteps([...steps]);
    if (log.length === 0) {
      setOptimizeLog(['脚本已经是最优状态，无需优化。']);
      return;
    }
    setSteps(optimized);
    syncToParent(optimized);
    setOptimizeLog(log);
  };

  // ===== 拖拽逻辑 =====
  const handleDragStart = (e, index) => {
    if (!e.target.closest('[data-drag-handle]')) { e.preventDefault(); return; }
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', index.toString());
    setDragState({ dragging: index, over: -1, pos: '' });
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const rect = e.currentTarget.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    const pos = e.clientY < midY ? 'top' : 'bottom';
    setDragState(prev => ({ ...prev, over: index, pos }));
  };

  const handleDragEnd = () => {
    setDragState({ dragging: -1, over: -1, pos: '' });
  };

  const handleDrop = (e, index) => {
    e.preventDefault();
    const fromIndex = parseInt(e.dataTransfer.getData('text/plain'));
    if (isNaN(fromIndex) || fromIndex === index) { handleDragEnd(); return; }
    const rect = e.currentTarget.getBoundingClientRect();
    const midY = rect.top + rect.height / 2;
    let toIndex = e.clientY < midY ? index : index + 1;
    if (fromIndex < toIndex) toIndex--;
    if (fromIndex !== toIndex) moveStep(fromIndex, toIndex);
    handleDragEnd();
  };

  if (steps.length === 0) {
    return (
      <div className="p-6">
        <ConfigPanel config={config} onChange={onConfigChange} />
        <div className="flex flex-col items-center justify-center py-12 text-gray-500">
          <AlertCircle size={48} className="mb-4 text-gray-300" />
          <p className="text-lg font-medium">暂无可解析的步骤</p>
          <p className="text-sm mt-2 mb-6">点击下方按钮添加第一个步骤，或在"代码编辑"中编写脚本</p>
          <AddStepPanel onAdd={(action) => addStepAtEnd(action)} />
        </div>
      </div>
    );
  }

  return (
    <div className="p-6">
      {/* 全局配置 */}
      <ConfigPanel config={config} onChange={onConfigChange} />

      {/* 统计栏 + 优化按钮 */}
      <div className="flex items-center justify-between mb-4 text-sm">
        <div className="flex items-center gap-4">
          <span className="text-gray-500">共 <strong className="text-blue-600">{steps.length}</strong> 个步骤</span>
          <span className="text-gray-300">|</span>
          <span className="text-gray-500">拖拽手柄排序 / 悬浮显示操作按钮</span>
        </div>
        <button
          onClick={handleOptimize}
          className="flex items-center gap-1.5 px-3 py-1.5 bg-gradient-to-r from-amber-500 to-orange-500 text-white text-xs font-medium rounded-lg hover:from-amber-600 hover:to-orange-600 shadow-sm transition-all"
          title="自动检测并修复冗余操作（如文件上传前的多余点击、重复点击等）"
        >
          <Wand2 size={14} /> 智能优化
        </button>
      </div>

      {/* 优化结果日志 */}
      {optimizeLog && (
        <div className={`mb-4 rounded-lg p-3 border ${optimizeLog[0].startsWith('脚本已经') ? 'bg-green-50 border-green-200' : 'bg-amber-50 border-amber-200'}`}>
          <div className="flex items-center justify-between mb-1">
            <span className={`text-xs font-medium ${optimizeLog[0].startsWith('脚本已经') ? 'text-green-700' : 'text-amber-700'}`}>
              {optimizeLog[0].startsWith('脚本已经') ? '无需优化' : `已优化 ${optimizeLog.length} 处`}
            </span>
            <button onClick={() => setOptimizeLog(null)} className="text-gray-400 hover:text-gray-600"><X size={14} /></button>
          </div>
          {optimizeLog.map((msg, i) => (
            <p key={i} className={`text-xs ${optimizeLog[0].startsWith('脚本已经') ? 'text-green-600' : 'text-amber-600'}`}>{msg}</p>
          ))}
        </div>
      )}

      {/* 步骤流程列表 */}
      <div className="bg-gray-50 rounded-lg p-4">
        {steps.map((step, index) => (
          <StepNode
            key={step.id}
            step={step}
            index={index}
            total={steps.length}
            onUpdate={updateStep}
            onDelete={deleteStep}
            onMoveUp={(i) => moveStep(i, i - 1)}
            onMoveDown={(i) => moveStep(i, i + 1)}
            onDuplicate={duplicateStep}
            onInsertBelow={handleInsertBelow}
            insertingBelow={insertAtIndex === index}
            onCancelInsert={handleCancelInsert}
            onDoInsert={insertStep}
            projectId={projectId}
            testFiles={testFiles}
            autoEdit={newlyInsertedId === step.id}
            onAutoEditDone={() => setNewlyInsertedId(null)}
            isDragging={dragState.dragging === index}
            isDragOver={dragState.over === index && dragState.dragging !== index}
            dragOverPos={dragState.pos}
            dragHandlers={{
              draggable: true,
              onDragStart: (e) => handleDragStart(e, index),
              onDragOver: (e) => handleDragOver(e, index),
              onDragEnd: handleDragEnd,
              onDrop: (e) => handleDrop(e, index),
            }}
          />
        ))}
      </div>

      {/* 底部添加步骤 */}
      <div className="mt-4">
        {showAddPanel ? (
          <AddStepPanel
            onAdd={(action) => addStepAtEnd(action)}
            onClose={() => setShowAddPanel(false)}
          />
        ) : (
          <button
            onClick={() => { setShowAddPanel(true); setInsertAtIndex(-1); }}
            className="w-full py-3 border-2 border-dashed border-gray-300 rounded-lg text-gray-500 hover:border-blue-400 hover:text-blue-600 hover:bg-blue-50 transition-colors flex items-center justify-center gap-2"
          >
            <Plus size={18} /> 添加步骤
          </button>
        )}
      </div>
    </div>
  );
}

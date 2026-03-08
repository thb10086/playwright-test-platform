const express = require('express');
const router = express.Router();
const db = require('../database');
const { v4: uuidv4 } = require('uuid');
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

// 确保截图目录存在
const screenshotsDir = path.join(__dirname, '../../data/screenshots');
const videosDir = path.join(__dirname, '../../data/videos');
const browserProfilesDir = path.join(__dirname, '../../data/browser-profiles');
if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });
if (!fs.existsSync(videosDir)) fs.mkdirSync(videosDir, { recursive: true });
if (!fs.existsSync(browserProfilesDir)) fs.mkdirSync(browserProfilesDir, { recursive: true });

// 活跃执行跟踪（用于中止功能）
const activeExecutions = new Map();

// 获取脚本的所有执行记录
router.get('/script/:scriptId', (req, res) => {
  try {
    const userId = req.user.userId;
    // 校验脚本所有权
    const script = db.prepare(`
      SELECT s.id FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.scriptId, userId);
    if (!script) {
      return res.status(404).json({ error: '脚本不存在' });
    }
    
    const executions = db.prepare(`
      SELECT * FROM executions 
      WHERE script_id = ? 
      ORDER BY created_at DESC
    `).all(req.params.scriptId);
    res.json(executions);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 获取单个执行记录详情
router.get('/:id', (req, res) => {
  try {
    const userId = req.user.userId;
    const execution = db.prepare(`
      SELECT e.*, s.name as script_name, s.script_content, p.base_url
      FROM executions e
      JOIN scripts s ON e.script_id = s.id
      JOIN projects p ON s.project_id = p.id
      WHERE e.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(req.params.id, userId);
    
    if (!execution) {
      return res.status(404).json({ error: '执行记录不存在' });
    }
    
    // 获取执行步骤
    const steps = db.prepare(`
      SELECT * FROM execution_steps WHERE execution_id = ? ORDER BY step_number
    `).all(req.params.id);
    
    // 获取异常记录
    const alerts = db.prepare(`
      SELECT * FROM alerts WHERE execution_id = ? ORDER BY created_at DESC
    `).all(req.params.id);
    
    res.json({ ...execution, steps, alerts });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 执行脚本（回放）
router.post('/run/:scriptId', async (req, res) => {
  const io = req.app.get('io');
  const scriptId = req.params.scriptId;
  const { 
    headless = true,
    stepInterval,
    timeout,
    retryCount,
    environmentId,
    useUserData = false
  } = req.body;
  
  try {
    const userId = req.user.userId;
    const script = db.prepare(`
      SELECT s.*, p.base_url
      FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL
                          OR p.id IN (SELECT project_id FROM project_members WHERE user_id = ?))
    `).get(scriptId, userId, userId);
    
    if (!script) return res.status(404).json({ error: '脚本不存在' });
    
    const execConfig = {
      stepInterval: stepInterval ?? script.step_interval ?? 500,
      timeout: timeout ?? script.timeout ?? 30000,
      retryCount: retryCount ?? script.retry_count ?? 0,
      useUserData: useUserData
    };
    
    const executionId = uuidv4();
    const startTime = new Date().toISOString();
    
    db.prepare(`
      INSERT INTO executions (id, script_id, status, start_time, step_interval, timeout, retry_count)
      VALUES (?, ?, 'running', ?, ?, ?, ?)
    `).run(executionId, scriptId, startTime, execConfig.stepInterval, execConfig.timeout, execConfig.retryCount);
    
    res.json({ executionId, status: 'running', config: execConfig });
    
    // 加载项目设置（前置脚本 + 环境变量）
    const settings = db.prepare('SELECT * FROM project_settings WHERE project_id = ?').get(script.project_id);
    let envVars = {};
    let preScriptId = null;
    if (settings) {
      try { envVars = JSON.parse(settings.environment_vars || '{}'); } catch (_) {}
      preScriptId = settings.pre_script_id || null;
    }
    
    // 环境切换：如果指定了environmentId，用该环境的base_url替换脚本中的URL
    if (environmentId) {
      const env = db.prepare('SELECT * FROM environments WHERE id = ? AND project_id = ?').get(environmentId, script.project_id);
      if (env) {
        // 将环境的base_url替换脚本中原有的base_url
        const originalUrl = script.base_url;
        if (originalUrl && env.base_url && originalUrl !== env.base_url) {
          script.script_content = script.script_content.split(originalUrl).join(env.base_url);
        }
        // 合并环境变量（环境变量优先级高于项目设置的变量）
        try {
          const envSpecificVars = JSON.parse(env.variables || '{}');
          envVars = { ...envVars, ...envSpecificVars };
        } catch (_) {}
        console.log(`使用环境 [${env.name}]: ${env.base_url}`);
      }
    }
    
    executeScriptWithPreScript(executionId, script, io, headless, execConfig, preScriptId, envVars);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 文件路径解析：将 setInputFiles 中的相对路径转为绝对路径
function resolveFilePaths(content, testFilesDir) {
  if (!content || !testFilesDir) return content;
  return content.replace(/\.setInputFiles\(\s*['"]((?![a-zA-Z]:[\\/])(?![/\\])[^'"]+)['"]\s*\)/g, (match, filePath) => {
    // 只处理相对路径（不以 / \ 或 C: 开头的）
    const absolutePath = path.join(testFilesDir, filePath).replace(/\\/g, '/');
    return `.setInputFiles('${absolutePath}')`;
  });
}

// 环境变量替换：将 {{VAR_NAME}} 替换为实际值
function replaceEnvVars(content, envVars) {
  if (!content || !envVars || Object.keys(envVars).length === 0) return content;
  return content.replace(/\{\{\s*([\w]+)\s*\}\}/g, (match, varName) => {
    return envVars.hasOwnProperty(varName) ? envVars[varName] : match;
  });
}

// 核心执行函数：支持前置脚本 + 环境变量
async function executeScriptWithPreScript(executionId, script, io, headless = true, config = {}, preScriptId = null, envVars = {}) {
  let browser = null;
  let context = null;
  const stepInterval = config.stepInterval || 500;
  const timeout = config.timeout || 30000;
  const maxRetries = config.retryCount || 0;
  const useUserData = config.useUserData || false; // 是否使用持久化浏览器上下文
  
  try {
    io.emit('execution:start', { executionId, config: { stepInterval, timeout, maxRetries } });
    
    // === 浏览器启动 ===
    const launchArgs = headless ? [] : ['--start-maximized', '--window-size=1920,1080'];
    const contextOptions = {
      viewport: headless ? { width: 1920, height: 1080 } : null,
      userAgent: headless ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36' : undefined,
      recordVideo: {
        dir: videosDir,
        size: { width: 1920, height: 1080 }
      }
    };
    
    if (useUserData) {
      // 持久化上下文：复用 Chrome 登录态/Cookie
      const userDataDir = path.join(__dirname, '../../data/browser-profiles', script.project_id || 'default');
      if (!fs.existsSync(userDataDir)) {
        fs.mkdirSync(userDataDir, { recursive: true });
      }
      // 持久化上下文不一定支持 recordVideo，单独处理
      const persistentOptions = { ...contextOptions };
      try {
        context = await chromium.launchPersistentContext(userDataDir, {
          headless: headless,
          args: launchArgs,
          ...persistentOptions
        });
      } catch (persistErr) {
        // recordVideo 可能不兼容，移除后重试
        console.log('[持久化上下文] 首次启动失败，移除recordVideo后重试:', persistErr.message.substring(0, 80));
        delete persistentOptions.recordVideo;
        context = await chromium.launchPersistentContext(userDataDir, {
          headless: headless,
          args: launchArgs,
          ...persistentOptions
        });
      }
      browser = context.browser ? context.browser() : null;
    } else {
      browser = await chromium.launch({
        headless: headless,
        args: launchArgs
      });
      context = await browser.newContext(contextOptions);
    }
    
    // 注册活跃执行（用于中止功能）
    activeExecutions.set(executionId, { browser, context, aborted: false });
    
    const page = useUserData ? context.pages()[0] || await context.newPage() : await context.newPage();
    page.setDefaultTimeout(timeout);
    
    // === 多页面管理 ===
    const pages = new Map();
    pages.set('page', page);
    let pageCounter = 0;
    
    // 监听新页面打开事件（点击 target="_blank" 链接等）
    context.on('page', (newPage) => {
      pageCounter++;
      const varName = `page${pageCounter}`;
      pages.set(varName, newPage);
      newPage.setDefaultTimeout(timeout);
      console.log(`[多页面] 新页面已打开，注册为 ${varName}`);
    });
    
    // 捕获浏览器 console 日志
    const consoleLogs = [];
    page.on('console', msg => {
      consoleLogs.push({ type: msg.type(), text: msg.text(), timestamp: new Date().toISOString() });
    });
    
    // === 前置脚本执行（如登录） ===
    if (preScriptId && preScriptId !== script.id) {
      const preScript = db.prepare('SELECT * FROM scripts WHERE id = ?').get(preScriptId);
      if (preScript) {
        const preTestFilesDir = path.join(__dirname, '../../data/test-files', script.project_id || '');
        const preContent = resolveFilePaths(replaceEnvVars(preScript.script_content, envVars), preTestFilesDir);
        const preSteps = parseScriptSteps(preContent);
        console.log(`执行前置脚本 [${preScript.name}]，共 ${preSteps.length} 步`);
        for (const step of preSteps) {
          try {
            await executeStep(page, step, script.base_url, timeout);
          } catch (e) {
            console.error(`前置脚本步骤失败: ${e.message}`);
            throw new Error(`前置脚本执行失败: ${e.message}`);
          }
        }
        // 前置脚本执行完毕，等待页面稳定
        await page.waitForTimeout(500);
      }
    }
    
    // === 正式脚本执行 ===
    // 文件上传路径解析：将相对路径转为绝对路径（基于项目测试文件目录）
    const testFilesDir = path.join(__dirname, '../../data/test-files', script.project_id || '');
    const scriptContent = resolveFilePaths(replaceEnvVars(script.script_content, envVars), testFilesDir);
    const steps = parseScriptSteps(scriptContent);
    
    let stepNumber = 0;
    for (const step of steps) {
      stepNumber++;
      const stepId = uuidv4();
      
      // 检查是否被中止
      const execState = activeExecutions.get(executionId);
      if (execState && execState.aborted) {
        throw new Error('执行已被用户中止');
      }
      
      // === 多页面特殊操作处理 ===
      if (step.action === 'waitForNewPage') {
        // 等待新页面打开（已通过 context.on('page') 自动注册）
        const targetVar = step.pageVar;
        if (!pages.has(targetVar)) {
          // 等待新页面出现
          const newPage = await context.waitForEvent('page', { timeout });
          pages.set(targetVar, newPage);
          newPage.setDefaultTimeout(timeout);
          console.log(`[多页面] waitForEvent 注册 ${targetVar}`);
        }
        continue;
      }
      
      if (step.action === 'getPageByIndex') {
        const allPages = context.pages();
        const idx = step.pageIndex || 0;
        if (idx < allPages.length) {
          pages.set(step.pageVar, allPages[idx]);
          console.log(`[多页面] pages()[${idx}] 注册为 ${step.pageVar}`);
        }
        continue;
      }
      
      if (step.action === 'pageClose') {
        const targetPage = pages.get(step.pageVar);
        if (targetPage && !targetPage.isClosed()) {
          await targetPage.close();
          pages.delete(step.pageVar);
          console.log(`[多页面] ${step.pageVar} 已关闭`);
        }
        continue;
      }
      
      // 根据 step.pageVar 选择正确的 page 对象
      let currentPage = pages.get(step.pageVar || 'page') || page;
      // 如果目标页面已关闭，回退到最后一个活跃页面
      if (currentPage.isClosed()) {
        const activePagesEntries = [...pages.entries()].filter(([, p]) => !p.isClosed());
        if (activePagesEntries.length > 0) {
          currentPage = activePagesEntries[activePagesEntries.length - 1][1];
          console.log(`[多页面] ${step.pageVar} 已关闭，回退到活跃页面`);
        }
      }
      
      // 步骤间隔等待
      if (stepNumber > 1 && stepInterval > 0) {
        await new Promise(resolve => setTimeout(resolve, stepInterval));
      }
      
      // 记录步骤开始
      db.prepare(`
        INSERT INTO execution_steps (id, execution_id, step_number, action, selector, value, status)
        VALUES (?, ?, ?, ?, ?, ?, 'running')
      `).run(stepId, executionId, stepNumber, step.action, step.selector || '', step.value || '');
      
      io.emit('execution:step', { 
        executionId, 
        stepNumber, 
        action: step.action,
        status: 'running' 
      });
      
      // 带重试的执行逻辑
      let lastError = null;
      let success = false;
      
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          if (attempt > 0) {
            console.log(`重试步骤 ${stepNumber}，第 ${attempt} 次`);
            io.emit('execution:step', { 
              executionId, 
              stepNumber, 
              action: step.action,
              status: 'retrying',
              attempt
            });
            await new Promise(resolve => setTimeout(resolve, 1000)); // 重试前等待1秒
          }
          
          await executeStep(currentPage, step, script.base_url, timeout);
          success = true;
          break;
        } catch (e) {
          lastError = e;
          console.log(`步骤 ${stepNumber} 第 ${attempt + 1} 次执行失败: ${e.message}`);
        }
      }
      
      if (success) {
        // 截图（使用 currentPage 而非固定 page，支持多页面场景）
        const screenshotPath = path.join(screenshotsDir, `${executionId}_step${stepNumber}.png`);
        let actualScreenshotPath = null;
        try {
          const screenshotPage = currentPage.isClosed() ? page : currentPage;
          await screenshotPage.screenshot({ path: screenshotPath });
          actualScreenshotPath = screenshotPath;
        } catch (screenshotErr) {
          console.log(`步骤 ${stepNumber} 成功但截图失败: ${screenshotErr.message}`);
        }
        
        // 更新步骤状态
        db.prepare(`
          UPDATE execution_steps SET status = 'success', screenshot_path = ? WHERE id = ?
        `).run(actualScreenshotPath, stepId);
        
        io.emit('execution:step', { 
          executionId, 
          stepNumber, 
          action: step.action,
          status: 'success' 
        });
        
      } else {
        // 步骤执行失败（所有重试都失败）
        const screenshotPath = path.join(screenshotsDir, `${executionId}_step${stepNumber}_error.png`);
        let actualScreenshotPath = null;
        try {
          const screenshotPage = currentPage.isClosed() ? page : currentPage;
          await screenshotPage.screenshot({ path: screenshotPath });
          actualScreenshotPath = screenshotPath;
        } catch (screenshotErr) {
          console.log(`步骤 ${stepNumber} 失败截图也失败（页面可能已关闭）: ${screenshotErr.message}`);
        }
        
        db.prepare(`
          UPDATE execution_steps 
          SET status = 'failed', error_message = ?, screenshot_path = ? 
          WHERE id = ?
        `).run(lastError.message, actualScreenshotPath, stepId);
        
        // 创建异常记录
        const alertId = uuidv4();
        db.prepare(`
          INSERT INTO alerts (id, execution_id, type, message, severity)
          VALUES (?, ?, 'step_failed', ?, 'error')
        `).run(alertId, executionId, `步骤 ${stepNumber} 失败: ${lastError.message}`);
        
        io.emit('execution:step', { 
          executionId, 
          stepNumber, 
          action: step.action,
          status: 'failed',
          error: lastError.message 
        });
        
        io.emit('alert', {
          executionId,
          type: 'error',
          message: `步骤 ${stepNumber} 执行失败: ${lastError.message}`
        });
        
        throw lastError;
      }
    }
    
    // 执行成功
    const endTime = new Date().toISOString();
    const startTime = db.prepare('SELECT start_time FROM executions WHERE id = ?').get(executionId).start_time;
    const duration = new Date(endTime) - new Date(startTime);
    
    // 注意：不在此处关闭 context/browser，统一由 finally 块处理，避免双重关闭
    const videoPath = path.join(videosDir, `${executionId}.webm`);
    
    db.prepare(`
      UPDATE executions 
      SET status = 'success', end_time = ?, duration = ?, result = 'passed', video_path = ?
      WHERE id = ?
    `).run(endTime, duration, videoPath, executionId);
    
    io.emit('execution:complete', { 
      executionId, 
      status: 'success',
      duration 
    });
    
  } catch (error) {
    const endTime = new Date().toISOString();
    const execState = activeExecutions.get(executionId);
    const wasAborted = execState && execState.aborted;
    const finalStatus = wasAborted ? 'aborted' : 'failed';
    
    db.prepare(`
      UPDATE executions 
      SET status = ?, end_time = ?, error_message = ?, result = 'failed'
      WHERE id = ?
    `).run(finalStatus, endTime, error.message, executionId);
    
    io.emit('execution:complete', { 
      executionId, 
      status: finalStatus,
      error: error.message 
    });
    
  } finally {
    activeExecutions.delete(executionId);
    try {
      if (browser) {
        await browser.close();
      } else if (context) {
        // 持久化上下文模式：没有独立 browser 对象，关闭 context 即可
        await context.close();
      }
    } catch (closeErr) {
      console.log('关闭浏览器/上下文时出错:', closeErr.message);
    }
  }
}

// 解析脚本步骤 - 支持Playwright Codegen生成的各种格式
function parseScriptSteps(scriptContent) {
  const steps = [];
  const lines = scriptContent.split('\n');
  
  for (const line of lines) {
    const trimmedLine = line.trim();
    if (!trimmedLine || trimmedLine.startsWith('//') || trimmedLine.startsWith('import') || 
        trimmedLine === '}' || trimmedLine === '});' ||
        trimmedLine.includes('browser.close') || trimmedLine.includes('context.close')) {
      continue;
    }
    
    // 跳过浏览器/上下文创建语句（但不跳过新页面赋值）
    if ((trimmedLine.startsWith('const') || trimmedLine.startsWith('await browser') || 
         trimmedLine.startsWith('await context')) && !trimmedLine.includes('waitForEvent')) {
      // 检测新页面赋值: const page1 = await context.waitForEvent('page') 等
      const newPageMatch = trimmedLine.match(/const\s+(page\d+)\s*=\s*await\s+(\w+)\.waitForEvent\(['"]page['"]\)/);
      if (newPageMatch) {
        steps.push({ action: 'waitForNewPage', pageVar: newPageMatch[1], rawLine: trimmedLine });
      }
      // 检测: const page1 = context.pages()[1] 等
      const pagesMatch = trimmedLine.match(/const\s+(page\d+)\s*=\s*(\w+)\.pages\(\)\[(\d+)\]/);
      if (pagesMatch) {
        steps.push({ action: 'getPageByIndex', pageVar: pagesMatch[1], pageIndex: parseInt(pagesMatch[3]), rawLine: trimmedLine });
      }
      continue;
    }
    
    // 提取页面变量名: page.xxx / page1.xxx / page2.xxx
    const pageVarMatch = trimmedLine.match(/(?:await\s+)?(page\d*)\./);
    const pageVar = pageVarMatch ? pageVarMatch[1] : 'page';
    
    // 处理 page.close() — 页面关闭操作
    if (trimmedLine.match(/page\d*\.close\(\)/)) {
      steps.push({ action: 'pageClose', pageVar, rawLine: trimmedLine });
      continue;
    }
    
    // ===== 操作类型优先检测（必须在选择器检测之前） =====
    // 这样可以正确处理 getByRole(...).setInputFiles() 等复合行

    // 解析 goto
    if (trimmedLine.includes('.goto(')) {
      const match = trimmedLine.match(/\.goto\(['"`]([^'"`]+)['"`]/);
      if (match) {
        steps.push({ action: 'goto', value: match[1] });
      }
    }
    // 解析 setInputFiles (文件上传) - 最高优先级，避免被 getByRole 等分支吞掉
    else if (trimmedLine.includes('.setInputFiles(')) {
      steps.push({ action: 'setInputFiles', rawLine: trimmedLine });
    }
    // 解析 waitAndClick 复合操作: waitFor + click 在同一行
    else if (trimmedLine.includes('.waitFor(') && trimmedLine.includes('.click(')) {
      steps.push({ action: 'waitAndClick', rawLine: trimmedLine });
    }
    // 解析 screenshot
    else if (trimmedLine.includes('.screenshot(')) {
      steps.push({ action: 'screenshot', rawLine: trimmedLine });
    }
    // 解析 waitForTimeout
    else if (trimmedLine.includes('.waitForTimeout(') || trimmedLine.includes('waitForTimeout(')) {
      const match = trimmedLine.match(/waitForTimeout\((\d+)\)/);
      if (match) {
        steps.push({ action: 'waitForTimeout', value: match[1] });
      }
    }
    // 解析 waitForURL
    else if (trimmedLine.includes('.waitForURL(')) {
      const match = trimmedLine.match(/\.waitForURL\(['"`]([^'"`]+)['"`]/);
      if (match) {
        steps.push({ action: 'waitForURL', value: match[1] });
      }
    }
    // 解析 waitForSelector
    else if (trimmedLine.includes('.waitForSelector(')) {
      const match = trimmedLine.match(/\.waitForSelector\(['"]([^'"]+)['"]/);
      if (match) {
        steps.push({ action: 'waitForSelector', selector: match[1] });
      }
    }
    // 解析 waitFor (with state) - 必须在 getByText 之前，因为 getByText(...).waitFor() 也需要匹配
    else if (trimmedLine.includes('.waitFor(')) {
      steps.push({ action: 'waitFor', rawLine: trimmedLine });
    }
    // ===== 以下是选择器 + 操作类型联合检测 =====
    // 解析 getByRole()
    else if (trimmedLine.includes('getByRole')) {
      const match = trimmedLine.match(/getByRole\(['"]([^'"]+)['"](?:,\s*\{[^}]*name:\s*['"]([^'"]+)['"])?/);
      if (match) {
        const selector = `role=${match[1]}[name="${match[2] || ''}"]`;
        if (trimmedLine.includes('.click(')) {
          steps.push({ action: 'click', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.fill(')) {
          const fillMatch = trimmedLine.match(/\.fill\(['"]([^'"]*)['"]/);
          steps.push({ action: 'fill', selector, value: fillMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.press(')) {
          const pressMatch = trimmedLine.match(/\.press\(['"]([^'"]+)['"]/);
          steps.push({ action: 'press', selector, value: pressMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.hover(')) {
          steps.push({ action: 'hover', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.check(')) {
          steps.push({ action: 'check', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.uncheck(')) {
          steps.push({ action: 'uncheck', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.selectOption(')) {
          const selMatch = trimmedLine.match(/\.selectOption\(['"]([^'"]*)['"]\)/);
          steps.push({ action: 'select', selector, value: selMatch?.[1] || '', rawLine: trimmedLine });
        } else {
          // 兜底：未识别的操作也保留 rawLine
          steps.push({ action: 'custom', rawLine: trimmedLine });
        }
      }
    }
    // 解析 getByText()
    else if (trimmedLine.includes('getByText')) {
      const match = trimmedLine.match(/getByText\(['"]([^'"]+)['"]/);
      if (match) {
        const selector = `text=${match[1]}`;
        if (trimmedLine.includes('.click(')) {
          steps.push({ action: 'click', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.fill(')) {
          const fillMatch = trimmedLine.match(/\.fill\(['"]([^'"]*)['"]/);
          steps.push({ action: 'fill', selector, value: fillMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.hover(')) {
          steps.push({ action: 'hover', selector, rawLine: trimmedLine });
        } else {
          steps.push({ action: 'custom', rawLine: trimmedLine });
        }
      }
    }
    // 解析 getByLabel()
    else if (trimmedLine.includes('getByLabel')) {
      const labelMatch = trimmedLine.match(/getByLabel\(['"]([^'"]+)['"]/);
      if (labelMatch) {
        const selector = `label=${labelMatch[1]}`;
        if (trimmedLine.includes('.click(')) {
          steps.push({ action: 'click', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.fill(')) {
          const fillMatch = trimmedLine.match(/\.fill\(['"]([^'"]*)['"]/);
          steps.push({ action: 'fill', selector, value: fillMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.press(')) {
          const pressMatch = trimmedLine.match(/\.press\(['"]([^'"]+)['"]/);
          steps.push({ action: 'press', selector, value: pressMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.check(')) {
          steps.push({ action: 'check', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.uncheck(')) {
          steps.push({ action: 'uncheck', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.hover(')) {
          steps.push({ action: 'hover', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.selectOption(')) {
          const selMatch = trimmedLine.match(/\.selectOption\(['"]([^'"]*)['"]\)/);
          steps.push({ action: 'select', selector, value: selMatch?.[1] || '', rawLine: trimmedLine });
        } else {
          steps.push({ action: 'custom', rawLine: trimmedLine });
        }
      }
    }
    // 解析 getByPlaceholder()
    else if (trimmedLine.includes('getByPlaceholder')) {
      const placeholderMatch = trimmedLine.match(/getByPlaceholder\(['"]([^'"]+)['"]/);
      if (placeholderMatch) {
        if (trimmedLine.includes('.fill(')) {
          const fillMatch = trimmedLine.match(/\.fill\(['"]([^'"]*)['"]/);
          steps.push({ action: 'fill', selector: `[placeholder="${placeholderMatch[1]}"]`, value: fillMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.click(')) {
          steps.push({ action: 'click', selector: `[placeholder="${placeholderMatch[1]}"]`, rawLine: trimmedLine });
        } else {
          steps.push({ action: 'custom', rawLine: trimmedLine });
        }
      }
    }
    // 解析 locator()
    else if (trimmedLine.includes('locator(')) {
      const locatorMatch = trimmedLine.match(/locator\(['"]([^'"]+)['"]/);
      if (locatorMatch) {
        if (trimmedLine.includes('.fill(')) {
          const fillMatch = trimmedLine.match(/\.fill\(['"]([^'"]*)['"]/);
          steps.push({ action: 'fill', selector: locatorMatch[1], value: fillMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.click(')) {
          steps.push({ action: 'click', selector: locatorMatch[1], rawLine: trimmedLine });
        } else if (trimmedLine.includes('.press(')) {
          const pressMatch = trimmedLine.match(/\.press\(['"]([^'"]+)['"]/);
          steps.push({ action: 'press', selector: locatorMatch[1], value: pressMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.hover(')) {
          steps.push({ action: 'hover', selector: locatorMatch[1], rawLine: trimmedLine });
        } else {
          steps.push({ action: 'custom', rawLine: trimmedLine });
        }
      }
    }
    // 解析 hover (无选择器匹配的情况)
    else if (trimmedLine.includes('.hover(')) {
      steps.push({ action: 'hover', rawLine: trimmedLine });
    }
    // 解析普通 click
    else if (trimmedLine.includes('.click(')) {
      const match = trimmedLine.match(/\.click\(['"]([^'"]+)['"]/);
      if (match) {
        steps.push({ action: 'click', selector: match[1] });
      } else {
        steps.push({ action: 'click', rawLine: trimmedLine });
      }
    }
    // 解析 fill
    else if (trimmedLine.includes('.fill(')) {
      const match = trimmedLine.match(/\.fill\(['"]([^'"]+)['"],\s*['"]([^'"]*)['"]/);
      if (match) {
        steps.push({ action: 'fill', selector: match[1], value: match[2] });
      }
    }
    // 解析 type
    else if (trimmedLine.includes('.type(')) {
      const match = trimmedLine.match(/\.type\(['"]([^'"]+)['"],\s*['"]([^'"]*)['"]/);
      if (match) {
        steps.push({ action: 'type', selector: match[1], value: match[2] });
      }
    }
    // 解析 press
    else if (trimmedLine.includes('.press(')) {
      const match = trimmedLine.match(/\.press\(['"]([^'"]+)['"]/);
      if (match) {
        steps.push({ action: 'press', value: match[1] });
      }
    }
    // 兜底：包含 await page/page1/page2. 的未知行也保留
    else if (/await\s+page\d*\./.test(trimmedLine) || trimmedLine.includes('await context.')) {
      steps.push({ action: 'custom', rawLine: trimmedLine });
    }
    
    // 给本轮新增的 step 统一注入 pageVar（避免逐个修改每处 push）
    if (steps.length > 0 && !steps[steps.length - 1].pageVar) {
      steps[steps.length - 1].pageVar = pageVar;
    }
  }
  
  return steps;
}

// 智能文件上传：先尝试原始locator，失败则查找页面上的 input[type=file]
async function smartSetInputFiles(page, locator, filePath, timeout = 30000) {
  // 策略1: 直接在目标元素上 setInputFiles（仅对 input[type=file] 有效）
  try {
    await locator.setInputFiles(filePath);
    console.log('文件上传成功 (直接locator):', filePath);
    return;
  } catch (e) {
    console.log('直接setInputFiles失败，尝试查找input[type=file]:', e.message);
  }

  // 策略2: 查找页面上所有 input[type=file] 并使用
  const fileInputs = page.locator('input[type="file"]');
  const count = await fileInputs.count();
  console.log(`页面上找到 ${count} 个 input[type=file]`);

  if (count === 1) {
    await fileInputs.setInputFiles(filePath);
    console.log('文件上传成功 (唯一input[type=file]):', filePath);
    return;
  }

  if (count > 1) {
    // 多个时使用最后一个（通常是当前活动的上传组件）
    await fileInputs.last().setInputFiles(filePath);
    console.log('文件上传成功 (最后一个input[type=file]):', filePath);
    return;
  }

  // 策略3: 某些框架动态创建 file input，等待一下再找
  await page.waitForTimeout(500);
  const retryInputs = page.locator('input[type="file"]');
  const retryCount = await retryInputs.count();
  if (retryCount > 0) {
    await retryInputs.last().setInputFiles(filePath);
    console.log('文件上传成功 (延迟查找input[type=file]):', filePath);
    return;
  }

  throw new Error(`文件上传失败: 页面上未找到 input[type=file] 元素，无法上传 ${filePath}`);
}

// 从rawLine中构建完整的Playwright locator（支持 .filter / .nth / .first / .last 等链式调用）
function buildLocatorFromRawLine(page, rawLine) {
  let locator = null;

  // 1. 基础 locator 构建
  if (rawLine.includes('getByRole')) {
    const m = rawLine.match(/getByRole\(['"]([^'"]+)['"](?:,\s*\{\s*name:\s*['"]([^'"]+)['"](?:,\s*exact:\s*(true|false))?\s*\})?/);
    if (m) {
      const opts = m[2] ? { name: m[2] } : undefined;
      if (opts && m[3] === 'true') opts.exact = true;
      locator = page.getByRole(m[1], opts);
    }
  } else if (rawLine.includes('getByLabel')) {
    const m = rawLine.match(/getByLabel\(['"]([^'"]+)['"]/);
    if (m) locator = page.getByLabel(m[1]);
  } else if (rawLine.includes('getByText')) {
    const m = rawLine.match(/getByText\(['"]([^'"]+)['"]/);
    if (m) locator = page.getByText(m[1]);
  } else if (rawLine.includes('getByPlaceholder')) {
    const m = rawLine.match(/getByPlaceholder\(['"]([^'"]+)['"]/);
    if (m) locator = page.getByPlaceholder(m[1]);
  } else if (rawLine.includes('locator(')) {
    const m = rawLine.match(/locator\(['"]([^'"]+)['"]\)/);
    if (m) locator = page.locator(m[1]);
  }

  if (!locator) return null;

  // 2. 链式调用处理: .filter({ hasText: '...' })
  const filterMatch = rawLine.match(/\.filter\(\s*\{\s*hasText:\s*['"]([^'"]+)['"]\s*\}\s*\)/);
  if (filterMatch) {
    locator = locator.filter({ hasText: filterMatch[1] });
  }

  // 3. .nth() / .first() / .last()
  const nthMatch = rawLine.match(/\.nth\((\d+)\)/);
  if (nthMatch) {
    locator = locator.nth(parseInt(nthMatch[1]));
  }
  if (rawLine.includes('.first()')) {
    locator = locator.first();
  } else if (rawLine.includes('.last()')) {
    locator = locator.last();
  }

  return locator;
}

// ========== 自愈选择器引擎 ==========
// 当原始选择器失败时，自动尝试降级策略找到目标元素
async function selfHealingLocate(page, rawLine, originalLocator, timeout) {
  const healTimeout = Math.min(timeout, 5000); // 自愈尝试用较短超时

  // 从 rawLine 中提取线索
  const nameMatch = rawLine.match(/name:\s*['"]([^'"]+)['"]/);
  const textMatch = rawLine.match(/getByText\(['"]([^'"]+)['"]/);
  const labelMatch = rawLine.match(/getByLabel\(['"]([^'"]+)['"]/);
  const placeholderMatch = rawLine.match(/getByPlaceholder\(['"]([^'"]+)['"]/);
  const roleMatch = rawLine.match(/getByRole\(['"]([^'"]+)['"]/);

  const strategies = [];

  // 策略1: 如果有 name 属性，尝试用 getByText 做模糊匹配（取前10个字符）
  if (nameMatch) {
    const partialText = nameMatch[1].substring(0, 10);
    strategies.push({
      name: `getByText(部分匹配: "${partialText}...")`,
      locator: page.getByText(partialText, { exact: false }).first()
    });
  }

  // 策略2: 如果是 getByRole，尝试只用 role 不带 name
  if (roleMatch && nameMatch) {
    strategies.push({
      name: `getByRole('${roleMatch[1]}') 不限name`,
      locator: page.getByRole(roleMatch[1]).first()
    });
  }

  // 策略3: 如果有文本，尝试部分匹配
  if (textMatch) {
    const partialText = textMatch[1].substring(0, 10);
    strategies.push({
      name: `getByText(部分: "${partialText}...")`,
      locator: page.getByText(partialText, { exact: false }).first()
    });
  }

  // 策略4: placeholder 回退
  if (placeholderMatch) {
    strategies.push({
      name: `CSS [placeholder*="${placeholderMatch[1].substring(0, 8)}"]`,
      locator: page.locator(`[placeholder*="${placeholderMatch[1].substring(0, 8)}"]`).first()
    });
  }

  // 策略5: label 回退
  if (labelMatch) {
    strategies.push({
      name: `getByLabel(部分: "${labelMatch[1].substring(0, 10)}")`,
      locator: page.getByLabel(labelMatch[1].substring(0, 10), { exact: false }).first()
    });
  }

  // 策略6: 如果是 textbox/searchbox role，尝试常见 CSS 选择器
  if (roleMatch && ['textbox', 'searchbox'].includes(roleMatch[1])) {
    strategies.push(
      { name: 'CSS input[type=text]:visible', locator: page.locator('input[type="text"]:visible').first() },
      { name: 'CSS input[type=search]:visible', locator: page.locator('input[type="search"]:visible').first() },
      { name: 'CSS textarea:visible', locator: page.locator('textarea:visible').first() },
      { name: 'CSS input:not([type]):visible', locator: page.locator('input:not([type]):visible').first() }
    );
  }

  // 策略7: 如果是 button role，尝试常见按钮选择器
  if (roleMatch && ['button', 'link'].includes(roleMatch[1])) {
    if (nameMatch) {
      strategies.push(
        { name: `CSS button含文本"${nameMatch[1].substring(0, 6)}"`, locator: page.locator(`button:has-text("${nameMatch[1].substring(0, 6)}")`).first() },
        { name: `CSS a含文本"${nameMatch[1].substring(0, 6)}"`, locator: page.locator(`a:has-text("${nameMatch[1].substring(0, 6)}")`).first() },
        { name: `CSS [type=submit]`, locator: page.locator('[type="submit"]').first() }
      );
    }
  }

  for (const strategy of strategies) {
    try {
      const count = await strategy.locator.count();
      if (count > 0) {
        // 验证元素可见
        const isVisible = await strategy.locator.isVisible();
        if (isVisible) {
          console.log(`[自愈选择器] 成功! 使用策略: ${strategy.name}`);
          return strategy.locator;
        }
      }
    } catch (e) {
      // 继续下一个策略
    }
  }

  console.log('[自愈选择器] 所有降级策略均失败');
  return null;
}

// 对 locator 执行指定操作
async function executeLocatorAction(locator, rawLine, timeout) {
  if (rawLine.includes('.click(')) {
    try {
      await locator.click({ timeout: Math.min(timeout, 5000) });
    } catch (clickErr) {
      // 降级: 通过 evaluate 直接调用 DOM click（使用 .first() 防止 strict mode）
      console.log('[降级] click失败，尝试JS注入点击:', clickErr.message.substring(0, 80));
      const safeLocator = locator.first();
      try {
        await safeLocator.evaluate(el => el.click());
        console.log('[降级] JS注入点击成功');
      } catch (evalErr) {
        // 最后尝试 dispatchEvent
        console.log('[降级] evaluate click也失败，尝试dispatchEvent:', evalErr.message.substring(0, 80));
        await safeLocator.dispatchEvent('click');
      }
    }
  } else if (rawLine.includes('.fill(')) {
    const fillMatch = rawLine.match(/\.fill\(['"]([^'"]*)['"]\)/);
    const fillValue = fillMatch?.[1] || '';
    try {
      await locator.fill(fillValue, { timeout: Math.min(timeout, 5000) });
    } catch (fillErr) {
      // 降级: 通过 evaluate 直接注入值（使用 .first() 防止 strict mode）
      console.log('[降级] fill失败，尝试JS注入填充:', fillErr.message.substring(0, 80));
      const safeLocator = locator.first();
      try {
        await safeLocator.evaluate((el, val) => {
          el.value = val;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
        }, fillValue);
        console.log('[降级] JS注入填充成功');
      } catch (evalErr) {
        // 最后降级: force fill via focus + type
        console.log('[降级] JS注入也失败，尝试focus+type:', evalErr.message.substring(0, 80));
        await safeLocator.focus({ timeout });
        await safeLocator.page().keyboard.type(fillValue);
      }
    }
  } else if (rawLine.includes('.press(')) {
    const pressMatch = rawLine.match(/\.press\(['"]([^'"]+)['"]\)/);
    await locator.press(pressMatch?.[1] || '', { timeout });
  } else if (rawLine.includes('.hover(')) {
    await locator.hover({ timeout });
  } else if (rawLine.includes('.check(')) {
    await locator.check({ timeout });
  } else if (rawLine.includes('.uncheck(')) {
    await locator.uncheck({ timeout });
  } else if (rawLine.includes('.selectOption(')) {
    const selMatch = rawLine.match(/\.selectOption\(['"]([^'"]*)['"]\)/);
    await locator.selectOption(selMatch?.[1] || '', { timeout });
  } else {
    throw new Error(`不支持的自愈操作: ${rawLine}`);
  }
}

// 执行单个步骤
async function executeStep(page, step, baseUrl, timeout = 30000) {
  
  // 如果有rawLine，使用统一的 locator 构建器执行
  if (step.rawLine) {
    const rawLine = step.rawLine.replace(/^await\s+/, '');
    console.log('执行原始行:', rawLine);

    // 使用统一构建器获取 locator（支持 .filter / .nth / .first / .last 等链式调用）
    const locator = buildLocatorFromRawLine(page, rawLine);

    if (locator) {
      try {
        // 根据操作类型执行
        if (rawLine.includes('.setInputFiles(')) {
          const fileMatch = rawLine.match(/\.setInputFiles\(['"]([^'"]*)['"]\)/);
          if (fileMatch) {
            await smartSetInputFiles(page, locator, fileMatch[1], timeout);
            return;
          }
        } else if (rawLine.includes('.click(') || rawLine.includes('.fill(') || 
                   rawLine.includes('.press(') || rawLine.includes('.hover(') ||
                   rawLine.includes('.check(') || rawLine.includes('.uncheck(') ||
                   rawLine.includes('.selectOption(')) {
          await executeLocatorAction(locator, rawLine, timeout);
          return;
        } else if (rawLine.includes('.waitFor(')) {
          const stateMatch = rawLine.match(/state:\s*['"]([^'"]+)['"]/);
          const timeoutMatch = rawLine.match(/timeout:\s*(\d+)/);
          await locator.waitFor({ state: stateMatch?.[1] || 'visible', timeout: timeoutMatch ? parseInt(timeoutMatch[1]) : timeout });
          return;
        }
      } catch (e) {
        console.log('通过locator执行失败，尝试自愈选择器:', e.message);
        // 对于 setInputFiles 失败，不要吞掉错误，直接抛出
        if (rawLine.includes('.setInputFiles(')) throw e;
        // 对于 waitFor 失败，不尝试自愈
        if (rawLine.includes('.waitFor(')) throw e;

        // === 自愈选择器尝试 ===
        try {
          const healedLocator = await selfHealingLocate(page, rawLine, locator, timeout);
          if (healedLocator) {
            await executeLocatorAction(healedLocator, rawLine, timeout);
            console.log('[自愈选择器] 操作执行成功');
            return;
          }
        } catch (healError) {
          console.log('[自愈选择器] 自愈操作也失败:', healError.message);
        }
        // 自愈也失败，抛出原始错误
        throw e;
      }
    }
  }
  
  switch (step.action) {
    case 'goto':
      let url = step.value;
      if (!url.startsWith('http')) {
        url = baseUrl + url;
      }
      await page.goto(url, { timeout, waitUntil: 'domcontentloaded' });
      break;
      
    case 'click':
      // 尝试多种方式点击
      try {
        if (step.selector.startsWith('role=')) {
          const [, role, name] = step.selector.match(/role=(\w+)\[name="([^"]*)"\]/) || [];
          if (role) {
            await page.getByRole(role, name ? { name } : undefined).click({ timeout });
          }
        } else if (step.selector.startsWith('text=')) {
          await page.getByText(step.selector.replace('text=', '')).click({ timeout });
        } else {
          await page.click(step.selector, { timeout });
        }
      } catch (e) {
        await page.locator(step.selector).click({ timeout });
      }
      break;
      
    case 'fill':
      try {
        await page.fill(step.selector, step.value || '', { timeout });
      } catch (e) {
        await page.locator(step.selector).fill(step.value || '', { timeout });
      }
      break;
      
    case 'type':
      await page.type(step.selector, step.value || '', { timeout });
      break;
      
    case 'press':
      if (step.selector) {
        await page.locator(step.selector).press(step.value);
      } else {
        await page.keyboard.press(step.value);
      }
      break;
      
    case 'waitForSelector':
      await page.waitForSelector(step.selector, { timeout });
      break;
      
    case 'waitForTimeout':
      await page.waitForTimeout(parseInt(step.value));
      break;
      
    case 'waitForURL':
      await page.waitForURL(step.value, { timeout });
      break;
      
    case 'hover':
      if (step.selector) {
        try {
          if (step.selector.startsWith('role=')) {
            const [, role, name] = step.selector.match(/role=(\w+)\[name="([^"]*)"\]/) || [];
            if (role) await page.getByRole(role, name ? { name } : undefined).hover({ timeout });
          } else if (step.selector.startsWith('text=')) {
            await page.getByText(step.selector.replace('text=', '')).hover({ timeout });
          } else {
            await page.locator(step.selector).hover({ timeout });
          }
        } catch (e) {
          await page.locator(step.selector).hover({ timeout });
        }
      }
      break;

    case 'setInputFiles': {
      // rawLine处理失败时的回退：从rawLine提取文件路径，直接查找 input[type=file]
      const fileMatch = step.rawLine?.match(/\.setInputFiles\(['"]([^'"]*)['"]\)/);
      if (fileMatch && fileMatch[1]) {
        console.log('setInputFiles 回退执行，文件:', fileMatch[1]);
        await smartSetInputFiles(page, page.locator('body'), fileMatch[1], timeout);
      } else {
        console.log('setInputFiles 无法提取文件路径，rawLine:', step.rawLine);
      }
      break;
    }

    case 'screenshot':
      await page.screenshot({ path: step.value || 'screenshot.png' });
      break;

    case 'waitFor':
      // waitFor with state - handled by rawLine
      break;

    case 'waitAndClick': {
      // 复合操作：等待元素出现 + 立即点击
      if (step.rawLine) {
        const locator = buildLocatorFromRawLine(page, step.rawLine.replace(/^await\s+/, ''));
        if (locator) {
          const stateMatch = step.rawLine.match(/state:\s*['"]([^'"]+)['"]/);
          const timeoutMatch = step.rawLine.match(/timeout:\s*(\d+)/);
          const waitTimeout = timeoutMatch ? parseInt(timeoutMatch[1]) : timeout;
          await locator.waitFor({ state: stateMatch?.[1] || 'visible', timeout: waitTimeout });
          await locator.click({ timeout });
        }
      } else if (step.selector) {
        // 从可视化编辑器生成的步骤
        let locator;
        if (step.selector.startsWith('role=')) {
          const [, role, name] = step.selector.match(/role=(\w+)\[name="([^"]*)"\]/) || [];
          locator = role ? page.getByRole(role, name ? { name } : undefined) : page.locator(step.selector);
        } else if (step.selector.startsWith('text=')) {
          locator = page.getByText(step.selector.replace('text=', ''));
        } else if (step.selector.startsWith('page.')) {
          locator = buildLocatorFromRawLine(page, step.selector);
        } else {
          locator = page.locator(step.selector);
        }
        if (locator) {
          const waitTimeout = step.waitTimeout ? parseInt(step.waitTimeout) : timeout;
          await locator.waitFor({ state: step.waitState || 'visible', timeout: waitTimeout });
          await locator.click({ timeout });
        }
      }
      break;
    }

    default:
      console.log(`未知操作: ${step.action}`);
  }
  
  // 每个步骤后等待一小段时间确保页面稳定
  await page.waitForTimeout(300);
}

// 获取当前用户的所有执行记录（专用API，避免N+1查询）
router.get('/all/recent', (req, res) => {
  try {
    const userId = req.user.userId;
    const limit = parseInt(req.query.limit) || 50;
    const executions = db.prepare(`
      SELECT e.*, s.name as script_name, p.name as project_name, p.id as project_id
      FROM executions e
      JOIN scripts s ON e.script_id = s.id
      JOIN projects p ON s.project_id = p.id
      WHERE (p.user_id = ? OR p.user_id IS NULL)
      ORDER BY e.created_at DESC
      LIMIT ?
    `).all(userId, limit);
    res.json(executions);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 获取当前用户的仪表盘统计数据
router.get('/stats/dashboard', (req, res) => {
  try {
    const userId = req.user.userId;
    
    const projectCount = db.prepare(`
      SELECT COUNT(*) as cnt FROM projects WHERE (user_id = ? OR user_id IS NULL)
    `).get(userId);
    
    const scriptCount = db.prepare(`
      SELECT COUNT(*) as cnt FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE (p.user_id = ? OR p.user_id IS NULL)
    `).get(userId);
    
    const execStats = db.prepare(`
      SELECT 
        COUNT(*) as total,
        SUM(CASE WHEN e.status = 'success' THEN 1 ELSE 0 END) as success_count
      FROM executions e
      JOIN scripts s ON e.script_id = s.id
      JOIN projects p ON s.project_id = p.id
      WHERE (p.user_id = ? OR p.user_id IS NULL)
    `).get(userId);
    
    res.json({
      projects: projectCount.cnt,
      scripts: scriptCount.cnt,
      executions: execStats.total,
      successRate: execStats.total > 0 
        ? Math.round((execStats.success_count / execStats.total) * 100) 
        : 0
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 获取所有异常记录
router.get('/alerts/all', (req, res) => {
  try {
    const userId = req.user.userId;
    const alerts = db.prepare(`
      SELECT a.*, e.script_id, s.name as script_name
      FROM alerts a
      JOIN executions e ON a.execution_id = e.id
      JOIN scripts s ON e.script_id = s.id
      JOIN projects p ON s.project_id = p.id
      WHERE (p.user_id = ? OR p.user_id IS NULL)
      ORDER BY a.created_at DESC
      LIMIT 100
    `).all(userId);
    res.json(alerts);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 中止执行
router.post('/stop/:executionId', (req, res) => {
  try {
    const { executionId } = req.params;
    const execState = activeExecutions.get(executionId);
    
    if (!execState) {
      // 检查是否已完成
      const exec = db.prepare('SELECT status FROM executions WHERE id = ?').get(executionId);
      if (exec && (exec.status === 'success' || exec.status === 'failed' || exec.status === 'aborted')) {
        return res.json({ message: '执行已结束', status: exec.status });
      }
      return res.status(404).json({ error: '执行不存在或已结束' });
    }
    
    // 标记为中止
    execState.aborted = true;
    
    // 强制关闭浏览器/上下文
    if (execState.browser) {
      execState.browser.close().catch(() => {});
    } else if (execState.context) {
      execState.context.close().catch(() => {});
    }
    
    res.json({ message: '执行中止请求已发送' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 确认异常
router.put('/alerts/:id/acknowledge', (req, res) => {
  try {
    db.prepare('UPDATE alerts SET acknowledged = 1 WHERE id = ?').run(req.params.id);
    res.json({ message: '异常已确认' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 批量执行脚本（支持脚本选择和执行配置）
router.post('/batch', async (req, res) => {
  const io = req.app.get('io');
  const { 
    scriptIds, 
    headless = true,
    stepInterval,
    timeout,
    retryCount 
  } = req.body;
  
  if (!scriptIds || !Array.isArray(scriptIds) || scriptIds.length === 0) {
    return res.status(400).json({ error: '请提供要执行的脚本ID列表' });
  }
  
  try {
    const batchId = uuidv4();
    const executions = [];
    
    // 获取所有脚本信息（含所有权校验）
    const userId = req.user.userId;
    for (const scriptId of scriptIds) {
      const script = db.prepare(`
        SELECT s.*, p.base_url
        FROM scripts s
        JOIN projects p ON s.project_id = p.id
        WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
      `).get(scriptId, userId);
      
      if (script) {
        const executionId = uuidv4();
        const startTime = new Date().toISOString();
        
        // 使用自定义配置或脚本默认配置
        const execConfig = {
          stepInterval: stepInterval ?? script.step_interval ?? 500,
          timeout: timeout ?? script.timeout ?? 30000,
          retryCount: retryCount ?? script.retry_count ?? 0
        };
        
        db.prepare(`
          INSERT INTO executions (id, script_id, status, start_time, step_interval, timeout, retry_count)
          VALUES (?, ?, 'pending', ?, ?, ?, ?)
        `).run(executionId, scriptId, startTime, execConfig.stepInterval, execConfig.timeout, execConfig.retryCount);
        
        executions.push({
          executionId,
          scriptId,
          scriptName: script.name,
          script,
          config: execConfig,
          headless
        });
      }
    }
    
    res.json({ 
      batchId, 
      message: `批量执行已启动，共 ${executions.length} 个脚本`,
      executions: executions.map(e => ({ 
        executionId: e.executionId, 
        scriptId: e.scriptId,
        scriptName: e.scriptName 
      }))
    });
    
    // 异步顺序执行所有脚本
    executeBatch(executions, io, batchId);
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 批量执行函数（支持前置脚本 + 环境变量）
async function executeBatch(executions, io, batchId) {
  let completed = 0;
  let failed = 0;
  
  // 加载项目设置（取第一个脚本的项目）
  let envVars = {};
  let preScriptId = null;
  if (executions.length > 0) {
    const projectId = executions[0].script.project_id;
    const settings = db.prepare('SELECT * FROM project_settings WHERE project_id = ?').get(projectId);
    if (settings) {
      try { envVars = JSON.parse(settings.environment_vars || '{}'); } catch (_) {}
      preScriptId = settings.pre_script_id || null;
    }
  }
  
  io.emit('batch:start', { batchId, total: executions.length });
  
  for (const exec of executions) {
    try {
      db.prepare(`UPDATE executions SET status = 'running' WHERE id = ?`).run(exec.executionId);
      io.emit('batch:progress', { 
        batchId, current: completed + failed + 1, total: executions.length,
        executionId: exec.executionId, scriptName: exec.scriptName, status: 'running'
      });
      
      const headless = exec.headless !== undefined ? exec.headless : true;
      await executeScriptWithPreScript(exec.executionId, exec.script, io, headless, exec.config || {}, preScriptId, envVars);
      
      const result = db.prepare('SELECT status FROM executions WHERE id = ?').get(exec.executionId);
      if (result.status === 'success') completed++;
      else failed++;
    } catch (error) {
      failed++;
      console.error(`批量执行脚本失败 ${exec.scriptName}:`, error.message);
    }
  }
  
  io.emit('batch:complete', { batchId, total: executions.length, completed, failed });
}

// 获取项目下所有脚本并批量执行
router.post('/batch/project/:projectId', async (req, res) => {
  const io = req.app.get('io');
  const { projectId } = req.params;
  const userId = req.user.userId;
  
  try {
    // 校验项目所有权
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(projectId, userId);
    if (!project) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }
    
    const scripts = db.prepare(`
      SELECT s.*, p.base_url
      FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.project_id = ?
    `).all(projectId);
    
    if (scripts.length === 0) {
      return res.status(404).json({ error: '该项目下没有脚本' });
    }
    
    const batchId = uuidv4();
    const executions = [];
    
    for (const script of scripts) {
      const executionId = uuidv4();
      const startTime = new Date().toISOString();
      
      db.prepare(`
        INSERT INTO executions (id, script_id, status, start_time)
        VALUES (?, ?, 'pending', ?)
      `).run(executionId, script.id, startTime);
      
      executions.push({
        executionId,
        scriptId: script.id,
        scriptName: script.name,
        script
      });
    }
    
    res.json({ 
      batchId, 
      message: `批量执行已启动，共 ${executions.length} 个脚本`,
      executions: executions.map(e => ({ 
        executionId: e.executionId, 
        scriptId: e.scriptId,
        scriptName: e.scriptName 
      }))
    });
    
    // 异步顺序执行所有脚本
    executeBatch(executions, io, batchId);
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.executeScriptWithPreScript = executeScriptWithPreScript;
module.exports = router;

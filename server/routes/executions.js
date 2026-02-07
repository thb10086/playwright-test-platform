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
if (!fs.existsSync(screenshotsDir)) fs.mkdirSync(screenshotsDir, { recursive: true });
if (!fs.existsSync(videosDir)) fs.mkdirSync(videosDir, { recursive: true });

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
    retryCount
  } = req.body;
  
  try {
    const userId = req.user.userId;
    const script = db.prepare(`
      SELECT s.*, p.base_url
      FROM scripts s
      JOIN projects p ON s.project_id = p.id
      WHERE s.id = ? AND (p.user_id = ? OR p.user_id IS NULL)
    `).get(scriptId, userId);
    
    if (!script) return res.status(404).json({ error: '脚本不存在' });
    
    const execConfig = {
      stepInterval: stepInterval ?? script.step_interval ?? 500,
      timeout: timeout ?? script.timeout ?? 30000,
      retryCount: retryCount ?? script.retry_count ?? 0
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
    
    executeScriptWithPreScript(executionId, script, io, headless, execConfig, preScriptId, envVars);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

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
  const stepInterval = config.stepInterval || 500;
  const timeout = config.timeout || 30000;
  const maxRetries = config.retryCount || 0;
  
  try {
    io.emit('execution:start', { executionId, config: { stepInterval, timeout, maxRetries } });
    
    browser = await chromium.launch({
      headless: headless,
      args: headless ? [] : ['--start-maximized', '--window-size=1920,1080']
    });
    
    const context = await browser.newContext({
      viewport: headless ? { width: 1920, height: 1080 } : null,
      recordVideo: {
        dir: videosDir,
        size: { width: 1920, height: 1080 }
      }
    });
    
    const page = await context.newPage();
    page.setDefaultTimeout(timeout);
    
    // === 前置脚本执行（如登录） ===
    if (preScriptId && preScriptId !== script.id) {
      const preScript = db.prepare('SELECT * FROM scripts WHERE id = ?').get(preScriptId);
      if (preScript) {
        const preContent = replaceEnvVars(preScript.script_content, envVars);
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
    const scriptContent = replaceEnvVars(script.script_content, envVars);
    const steps = parseScriptSteps(scriptContent);
    
    let stepNumber = 0;
    for (const step of steps) {
      stepNumber++;
      const stepId = uuidv4();
      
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
          
          await executeStep(page, step, script.base_url, timeout);
          success = true;
          break;
        } catch (e) {
          lastError = e;
          console.log(`步骤 ${stepNumber} 第 ${attempt + 1} 次执行失败: ${e.message}`);
        }
      }
      
      if (success) {
        // 截图
        const screenshotPath = path.join(screenshotsDir, `${executionId}_step${stepNumber}.png`);
        await page.screenshot({ path: screenshotPath });
        
        // 更新步骤状态
        db.prepare(`
          UPDATE execution_steps SET status = 'success', screenshot_path = ? WHERE id = ?
        `).run(screenshotPath, stepId);
        
        io.emit('execution:step', { 
          executionId, 
          stepNumber, 
          action: step.action,
          status: 'success' 
        });
        
      } else {
        // 步骤执行失败（所有重试都失败）
        const screenshotPath = path.join(screenshotsDir, `${executionId}_step${stepNumber}_error.png`);
        await page.screenshot({ path: screenshotPath });
        
        db.prepare(`
          UPDATE execution_steps 
          SET status = 'failed', error_message = ?, screenshot_path = ? 
          WHERE id = ?
        `).run(lastError.message, screenshotPath, stepId);
        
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
    
    await context.close();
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
    
    db.prepare(`
      UPDATE executions 
      SET status = 'failed', end_time = ?, error_message = ?, result = 'failed'
      WHERE id = ?
    `).run(endTime, error.message, executionId);
    
    io.emit('execution:complete', { 
      executionId, 
      status: 'failed',
      error: error.message 
    });
    
  } finally {
    if (browser) {
      await browser.close();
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
        trimmedLine.startsWith('const') || trimmedLine.startsWith('await browser') ||
        trimmedLine.startsWith('await context') || trimmedLine === '}' || trimmedLine === '});' ||
        trimmedLine.includes('browser.close') || trimmedLine.includes('context.close')) {
      continue;
    }
    
    // 解析 goto
    if (trimmedLine.includes('.goto(')) {
      const match = trimmedLine.match(/\.goto\(['"``]([^'"`]+)['"``]/);
      if (match) {
        steps.push({ action: 'goto', value: match[1] });
      }
    }
    // 解析 getByRole() - 支持 click, fill, press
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
        }
      }
    }
    // 解析 getByText() - 支持 click, fill
    else if (trimmedLine.includes('getByText')) {
      const match = trimmedLine.match(/getByText\(['"]([^'"]+)['"]/);
      if (match) {
        const selector = `text=${match[1]}`;
        if (trimmedLine.includes('.click(')) {
          steps.push({ action: 'click', selector, rawLine: trimmedLine });
        } else if (trimmedLine.includes('.fill(')) {
          const fillMatch = trimmedLine.match(/\.fill\(['"]([^'"]*)['"]/);
          steps.push({ action: 'fill', selector, value: fillMatch?.[1] || '', rawLine: trimmedLine });
        }
      }
    }
    // 解析 getByPlaceholder().fill() 或 .click()
    else if (trimmedLine.includes('getByPlaceholder')) {
      const placeholderMatch = trimmedLine.match(/getByPlaceholder\(['"]([^'"]+)['"]/);
      if (placeholderMatch) {
        if (trimmedLine.includes('.fill(')) {
          const fillMatch = trimmedLine.match(/\.fill\(['"]([^'"]*)['"]/);
          steps.push({ action: 'fill', selector: `[placeholder="${placeholderMatch[1]}"]`, value: fillMatch?.[1] || '', rawLine: trimmedLine });
        } else if (trimmedLine.includes('.click(')) {
          steps.push({ action: 'click', selector: `[placeholder="${placeholderMatch[1]}"]`, rawLine: trimmedLine });
        }
      }
    }
    // 解析 locator().click() 或 .fill()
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
        }
      }
    }
    // 解析普通 click
    else if (trimmedLine.includes('.click(')) {
      const match = trimmedLine.match(/\.click\(['"]([^'"]+)['"]/);
      if (match) {
        steps.push({ action: 'click', selector: match[1] });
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
    // 解析 waitForSelector
    else if (trimmedLine.includes('.waitForSelector(')) {
      const match = trimmedLine.match(/\.waitForSelector\(['"]([^'"]+)['"]/);
      if (match) {
        steps.push({ action: 'waitForSelector', selector: match[1] });
      }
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
      const match = trimmedLine.match(/\.waitForURL\(['"``]([^'"`]+)['"``]/);
      if (match) {
        steps.push({ action: 'waitForURL', value: match[1] });
      }
    }
  }
  
  return steps;
}

// 执行单个步骤
async function executeStep(page, step, baseUrl, timeout = 30000) {
  
  // 如果有rawLine，尝试直接执行（用于复杂的Playwright语句）
  if (step.rawLine) {
    try {
      // 提取并执行await语句
      const rawLine = step.rawLine.replace(/^await\s+/, '');
      console.log('执行原始行:', rawLine);
      
      // 处理 getByRole, getByText, getByPlaceholder 等
      if (rawLine.includes('getByRole')) {
        const roleMatch = rawLine.match(/getByRole\(['"]([^'"]+)['"](?:,\s*\{\s*name:\s*['"]([^'"]+)['"]\s*\})?/);
        if (roleMatch) {
          let locator = page.getByRole(roleMatch[1], roleMatch[2] ? { name: roleMatch[2] } : undefined);
          // 处理 .nth() 链式调用
          const nthMatch = rawLine.match(/\.nth\((\d+)\)/);
          if (nthMatch) {
            locator = locator.nth(parseInt(nthMatch[1]));
          }
          if (rawLine.includes('.click(')) {
            await locator.click({ timeout });
          } else if (rawLine.includes('.fill(')) {
            const fillMatch = rawLine.match(/\.fill\(['"]([^'"]*)['"]\)/);
            await locator.fill(fillMatch?.[1] || '', { timeout });
          } else if (rawLine.includes('.press(')) {
            const pressMatch = rawLine.match(/\.press\(['"]([^'"]+)['"]\)/);
            await locator.press(pressMatch?.[1] || '', { timeout });
          }
          return;
        }
      }
      
      if (rawLine.includes('getByText')) {
        const textMatch = rawLine.match(/getByText\(['"]([^'"]+)['"]/);
        if (textMatch) {
          const locator = page.getByText(textMatch[1]);
          if (rawLine.includes('.click(')) {
            await locator.click({ timeout });
          }
          return;
        }
      }
      
      if (rawLine.includes('getByPlaceholder')) {
        const placeholderMatch = rawLine.match(/getByPlaceholder\(['"]([^'"]+)['"]/);
        if (placeholderMatch) {
          const locator = page.getByPlaceholder(placeholderMatch[1]);
          if (rawLine.includes('.click(')) {
            await locator.click({ timeout });
          } else if (rawLine.includes('.fill(')) {
            const fillMatch = rawLine.match(/\.fill\(['"]([^'"]*)['"]\)/);
            await locator.fill(fillMatch?.[1] || '', { timeout });
          }
          return;
        }
      }
      
      if (rawLine.includes('locator(')) {
        const locatorMatch = rawLine.match(/locator\(['"]([^'"]+)['"]\)/);
        if (locatorMatch) {
          let locator = page.locator(locatorMatch[1]);
          // 处理 .nth() 链式调用
          const nthMatch = rawLine.match(/\.nth\((\d+)\)/);
          if (nthMatch) {
            locator = locator.nth(parseInt(nthMatch[1]));
          }
          // 处理 .first() 和 .last()
          if (rawLine.includes('.first()')) {
            locator = locator.first();
          } else if (rawLine.includes('.last()')) {
            locator = locator.last();
          }
          if (rawLine.includes('.click(')) {
            await locator.click({ timeout });
          } else if (rawLine.includes('.fill(')) {
            const fillMatch = rawLine.match(/\.fill\(['"]([^'"]*)['"]\)/);
            await locator.fill(fillMatch?.[1] || '', { timeout });
          } else if (rawLine.includes('.press(')) {
            const pressMatch = rawLine.match(/\.press\(['"]([^'"]+)['"]\)/);
            await locator.press(pressMatch?.[1] || '', { timeout });
          }
          return;
        }
      }
    } catch (e) {
      console.log('执行原始行失败，尝试基本操作:', e.message);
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

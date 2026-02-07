const express = require('express');
const router = express.Router();
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

// 存储活跃的录制会话
const activeSessions = new Map();
// 存储已完成的录制（浏览器关闭后）
const completedSessions = new Map();

// 启动录制
router.post('/start', async (req, res) => {
  const { url, projectId } = req.body;
  const io = req.app.get('io');
  
  if (!url) {
    return res.status(400).json({ error: 'URL地址是必填的' });
  }
  
  const sessionId = Date.now().toString();
  
  try {
    // 使用 playwright codegen 命令启动录制
    const outputPath = path.join(__dirname, '../../data/recordings', `${sessionId}.js`);
    const recordingsDir = path.dirname(outputPath);
    
    if (!fs.existsSync(recordingsDir)) {
      fs.mkdirSync(recordingsDir, { recursive: true });
    }
    
    // 启动 codegen 进程
    const codegenProcess = spawn('npx', [
      'playwright', 'codegen',
      url,
      '-o', outputPath,
      '--target', 'javascript'
    ], {
      shell: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });
    
    activeSessions.set(sessionId, {
      process: codegenProcess,
      outputPath,
      url,
      projectId,
      startTime: new Date(),
      isActive: true
    });
    
    codegenProcess.stdout.on('data', (data) => {
      console.log(`Codegen stdout: ${data}`);
    });
    
    codegenProcess.stderr.on('data', (data) => {
      console.log(`Codegen stderr: ${data}`);
    });
    
    codegenProcess.on('close', (code) => {
      console.log(`Codegen process exited with code ${code}`);
      
      const session = activeSessions.get(sessionId);
      if (!session) return;
      
      // 等待文件写入完成
      setTimeout(() => {
        let scriptContent = '';
        if (fs.existsSync(outputPath)) {
          scriptContent = fs.readFileSync(outputPath, 'utf-8');
        }
        
        // 保存到已完成会话
        completedSessions.set(sessionId, {
          scriptContent,
          url: session.url,
          projectId: session.projectId,
          completedAt: new Date()
        });
        
        // 从活跃会话中移除
        activeSessions.delete(sessionId);
        
        // 通知前端
        io.emit('recording:complete', {
          sessionId,
          scriptContent,
          url: session.url
        });
        
        console.log(`录制完成，脚本长度: ${scriptContent.length}`);
        
        // 5分钟后清理已完成会话
        setTimeout(() => {
          completedSessions.delete(sessionId);
        }, 5 * 60 * 1000);
      }, 500);
    });
    
    io.emit('recording:started', { sessionId, url });
    
    res.json({ 
      sessionId, 
      message: '录制已启动，请在打开的浏览器中进行操作',
      outputPath
    });
    
  } catch (error) {
    console.error('启动录制失败:', error);
    res.status(500).json({ error: error.message });
  }
});

// 停止录制
router.post('/stop/:sessionId', async (req, res) => {
  const { sessionId } = req.params;
  
  // 先检查是否已完成
  const completed = completedSessions.get(sessionId);
  if (completed) {
    completedSessions.delete(sessionId);
    return res.json({ 
      message: '录制已完成',
      scriptContent: completed.scriptContent,
      url: completed.url
    });
  }
  
  const session = activeSessions.get(sessionId);
  
  if (!session) {
    // 检查文件是否存在
    const outputPath = path.join(__dirname, '../../data/recordings', `${sessionId}.js`);
    if (fs.existsSync(outputPath)) {
      const scriptContent = fs.readFileSync(outputPath, 'utf-8');
      return res.json({ 
        message: '录制已完成',
        scriptContent,
        url: ''
      });
    }
    return res.status(404).json({ error: '录制会话不存在或已过期' });
  }
  
  try {
    // 关闭 codegen 进程
    if (session.process) {
      session.process.kill('SIGTERM');
    }
    
    // 等待文件生成
    await new Promise(resolve => setTimeout(resolve, 1500));
    
    let scriptContent = '';
    if (fs.existsSync(session.outputPath)) {
      scriptContent = fs.readFileSync(session.outputPath, 'utf-8');
    }
    
    activeSessions.delete(sessionId);
    
    res.json({ 
      message: '录制已停止',
      scriptContent,
      url: session.url
    });
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 获取录制状态
router.get('/status/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  
  // 检查是否已完成
  const completed = completedSessions.get(sessionId);
  if (completed) {
    return res.json({
      status: 'completed',
      scriptContent: completed.scriptContent,
      url: completed.url
    });
  }
  
  const session = activeSessions.get(sessionId);
  
  if (!session) {
    return res.json({ status: 'not_found' });
  }
  
  res.json({
    status: 'recording',
    url: session.url,
    startTime: session.startTime
  });
});

// 获取已完成会话的脚本
router.get('/completed/:sessionId', (req, res) => {
  const { sessionId } = req.params;
  const completed = completedSessions.get(sessionId);
  
  if (!completed) {
    // 尝试从文件读取
    const outputPath = path.join(__dirname, '../../data/recordings', `${sessionId}.js`);
    if (fs.existsSync(outputPath)) {
      const scriptContent = fs.readFileSync(outputPath, 'utf-8');
      return res.json({ scriptContent, url: '' });
    }
    return res.status(404).json({ error: '录制不存在' });
  }
  
  res.json({
    scriptContent: completed.scriptContent,
    url: completed.url
  });
});

// 获取所有活跃的录制会话
router.get('/sessions', (req, res) => {
  const sessions = [];
  activeSessions.forEach((value, key) => {
    sessions.push({
      sessionId: key,
      url: value.url,
      projectId: value.projectId,
      startTime: value.startTime,
      status: 'recording'
    });
  });
  completedSessions.forEach((value, key) => {
    sessions.push({
      sessionId: key,
      url: value.url,
      projectId: value.projectId,
      completedAt: value.completedAt,
      status: 'completed',
      hasScript: !!value.scriptContent
    });
  });
  res.json(sessions);
});

// 使用内置方式录制（备用方案）
router.post('/start-inline', async (req, res) => {
  const { url, projectId } = req.body;
  const io = req.app.get('io');
  
  if (!url) {
    return res.status(400).json({ error: 'URL地址是必填的' });
  }
  
  const sessionId = Date.now().toString();
  
  try {
    const browser = await chromium.launch({
      headless: false,
      args: ['--start-maximized']
    });
    
    const context = await browser.newContext({
      viewport: null
    });
    
    const page = await context.newPage();
    
    // 记录用户操作
    const actions = [];
    
    // 监听各种事件
    page.on('load', () => {
      actions.push({
        action: 'goto',
        value: page.url(),
        timestamp: Date.now()
      });
    });
    
    // 注入录制脚本
    await context.exposeFunction('__recordAction', (action) => {
      actions.push(action);
      io.emit('recording:action', { sessionId, action });
    });
    
    await page.addInitScript(() => {
      document.addEventListener('click', (e) => {
        const selector = getUniqueSelector(e.target);
        window.__recordAction({
          action: 'click',
          selector: selector,
          timestamp: Date.now()
        });
      }, true);
      
      document.addEventListener('input', (e) => {
        const selector = getUniqueSelector(e.target);
        window.__recordAction({
          action: 'fill',
          selector: selector,
          value: e.target.value,
          timestamp: Date.now()
        });
      }, true);
      
      function getUniqueSelector(element) {
        if (element.id) return `#${element.id}`;
        if (element.name) return `[name="${element.name}"]`;
        if (element.className) {
          const classes = element.className.split(' ').filter(c => c).join('.');
          if (classes) return `.${classes}`;
        }
        return element.tagName.toLowerCase();
      }
    });
    
    await page.goto(url);
    
    activeSessions.set(sessionId, {
      browser,
      context,
      page,
      actions,
      url,
      projectId,
      startTime: new Date()
    });
    
    io.emit('recording:started', { sessionId, url });
    
    res.json({
      sessionId,
      message: '录制已启动，请在浏览器中进行操作'
    });
    
  } catch (error) {
    console.error('启动内联录制失败:', error);
    res.status(500).json({ error: error.message });
  }
});

// 停止内联录制
router.post('/stop-inline/:sessionId', async (req, res) => {
  const { sessionId } = req.params;
  const session = activeSessions.get(sessionId);
  
  if (!session || !session.browser) {
    return res.status(404).json({ error: '录制会话不存在' });
  }
  
  try {
    await session.browser.close();
    
    // 生成脚本
    const scriptContent = generateScript(session.actions, session.url);
    
    activeSessions.delete(sessionId);
    
    res.json({
      message: '录制已停止',
      scriptContent,
      actions: session.actions
    });
    
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 生成Playwright脚本
function generateScript(actions, baseUrl) {
  let script = `// Playwright 自动生成脚本
// 录制时间: ${new Date().toISOString()}
// 目标URL: ${baseUrl}

const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

`;

  for (const action of actions) {
    switch (action.action) {
      case 'goto':
        script += `  await page.goto('${action.value}');\n`;
        break;
      case 'click':
        script += `  await page.click('${action.selector}');\n`;
        break;
      case 'fill':
        script += `  await page.fill('${action.selector}', '${action.value || ''}');\n`;
        break;
      case 'type':
        script += `  await page.type('${action.selector}', '${action.value || ''}');\n`;
        break;
    }
  }

  script += `
  await browser.close();
})();
`;

  return script;
}

module.exports = router;

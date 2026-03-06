const express = require('express');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const db = require('./database');

async function startServer() {
  // 等待数据库初始化完成
  await db.ready;
  console.log('数据库就绪');

  const { router: authRoutes, authMiddleware } = require('./routes/auth');
  const projectRoutes = require('./routes/projects');
  const scriptRoutes = require('./routes/scripts');
  const executionRoutes = require('./routes/executions');
  const recorderRoutes = require('./routes/recorder');
  const settingsRoutes = require('./routes/settings');
  const suitesRoutes = require('./routes/suites');
  const testfilesRoutes = require('./routes/testfiles');
  const environmentRoutes = require('./routes/environments');
  const memberRoutes = require('./routes/members');

  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: {
      origin: true,
      methods: ["GET", "POST", "PUT", "DELETE"],
      credentials: true
    }
  });

  app.use(cors({
    origin: true,
    credentials: true
  }));
  app.use(express.json({ limit: '50mb' }));
  app.use(express.static(path.join(__dirname, '../client/dist')));

  // 将socket.io实例和authMiddleware传递给路由
  app.set('io', io);
  app.set('authMiddleware', authMiddleware);

  // API路由
  app.use('/api/auth', authRoutes);
  app.use('/api/projects', authMiddleware, projectRoutes);
  app.use('/api/scripts', authMiddleware, scriptRoutes);
  app.use('/api/executions', authMiddleware, executionRoutes);
  app.use('/api/recorder', authMiddleware, recorderRoutes);
  app.use('/api/settings', authMiddleware, settingsRoutes);
  app.use('/api/suites', authMiddleware, suitesRoutes);
  app.use('/api/testfiles', authMiddleware, testfilesRoutes);
  app.use('/api/environments', authMiddleware, environmentRoutes);
  app.use('/api/members', authMiddleware, memberRoutes);

  // Socket.IO连接处理
  io.on('connection', (socket) => {
    console.log('客户端已连接:', socket.id);
    
    socket.on('disconnect', () => {
      console.log('客户端已断开:', socket.id);
    });
  });

  // 全局错误处理
  app.use((err, req, res, next) => {
    console.error('服务器错误:', err);
    res.status(500).json({ 
      error: '服务器内部错误', 
      message: err.message 
    });
  });

  // 生产环境下服务前端
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/dist/index.html'));
  });

  const PORT = process.env.PORT || 3001;
  server.listen(PORT, () => {
    console.log(`
╔════════════════════════════════════════════════════════════╗
║     Playwright 测试自动化平台 - 服务已启动                    ║
║     服务地址: http://localhost:${PORT}                        ║
╚════════════════════════════════════════════════════════════╝
    `);
  });

  return { app, io };
}

startServer().catch(err => {
  console.error('服务器启动失败:', err);
  process.exit(1);
});

const express = require('express');
const router = express.Router();
const db = require('../database');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');

// 测试文件存储目录
const TEST_FILES_DIR = path.join(__dirname, '../../data/test-files');

// 确保目录存在
if (!fs.existsSync(TEST_FILES_DIR)) {
  fs.mkdirSync(TEST_FILES_DIR, { recursive: true });
}

// multer 配置
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const projectDir = path.join(TEST_FILES_DIR, req.params.projectId);
    if (!fs.existsSync(projectDir)) {
      fs.mkdirSync(projectDir, { recursive: true });
    }
    cb(null, projectDir);
  },
  filename: (req, file, cb) => {
    // 保留原始文件名（解决中文文件名问题）
    const originalName = Buffer.from(file.originalname, 'latin1').toString('utf8');
    cb(null, originalName);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 } // 50MB
});

// 获取项目的测试文件列表
router.get('/:projectId', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId } = req.params;

    // 校验项目权限
    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(projectId, userId);
    if (!project) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const projectDir = path.join(TEST_FILES_DIR, projectId);
    if (!fs.existsSync(projectDir)) {
      return res.json([]);
    }

    const files = fs.readdirSync(projectDir).map(filename => {
      const filePath = path.join(projectDir, filename);
      const stat = fs.statSync(filePath);
      return {
        name: filename,
        size: stat.size,
        absolutePath: filePath,
        updatedAt: stat.mtime.toISOString()
      };
    });

    res.json(files);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 上传测试文件
router.post('/:projectId/upload', upload.array('files', 10), (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId } = req.params;

    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(projectId, userId);
    if (!project) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const uploaded = (req.files || []).map(f => ({
      name: Buffer.from(f.originalname, 'latin1').toString('utf8'),
      size: f.size,
      absolutePath: f.path
    }));

    res.json({ message: `成功上传 ${uploaded.length} 个文件`, files: uploaded });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 删除测试文件
router.delete('/:projectId/:filename', (req, res) => {
  try {
    const userId = req.user.userId;
    const { projectId, filename } = req.params;

    const project = db.prepare('SELECT id FROM projects WHERE id = ? AND (user_id = ? OR user_id IS NULL)').get(projectId, userId);
    if (!project) {
      return res.status(404).json({ error: '项目不存在或无权限' });
    }

    const filePath = path.join(TEST_FILES_DIR, projectId, filename);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
      res.json({ message: '文件已删除' });
    } else {
      res.status(404).json({ error: '文件不存在' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// 获取项目测试文件目录的绝对路径
router.get('/:projectId/basepath', (req, res) => {
  const projectDir = path.join(TEST_FILES_DIR, req.params.projectId);
  if (!fs.existsSync(projectDir)) {
    fs.mkdirSync(projectDir, { recursive: true });
  }
  res.json({ basePath: projectDir });
});

module.exports = router;

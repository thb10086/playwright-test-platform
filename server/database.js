const initSqlJs = require('sql.js');
const path = require('path');
const fs = require('fs');

// 确保数据目录存在
const dataDir = path.join(__dirname, '../data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'test-platform.db');

// 创建兼容better-sqlite3的包装器
class DatabaseWrapper {
  constructor() {
    this.db = null;
    this.ready = false;
  }

  async init() {
    const SQL = await initSqlJs();
    
    // 尝试加载已存在的数据库
    if (fs.existsSync(dbPath)) {
      const buffer = fs.readFileSync(dbPath);
      this.db = new SQL.Database(buffer);
    } else {
      this.db = new SQL.Database();
    }
    
    this.ready = true;
    this._initTables();
    this._runMigrations();
    this._startAutoSave();
    console.log('数据库初始化完成');
    return this;
  }

  _initTables() {
    this.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password TEXT NOT NULL,
        display_name TEXT,
        role TEXT DEFAULT 'user',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        name TEXT NOT NULL,
        description TEXT,
        base_url TEXT NOT NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS scripts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        script_content TEXT NOT NULL,
        script_type TEXT DEFAULT 'playwright',
        status TEXT DEFAULT 'draft',
        step_interval INTEGER DEFAULT 500,
        timeout INTEGER DEFAULT 30000,
        retry_count INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS project_settings (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL UNIQUE,
        default_step_interval INTEGER DEFAULT 500,
        default_timeout INTEGER DEFAULT 30000,
        default_retry_count INTEGER DEFAULT 0,
        environment_vars TEXT DEFAULT '{}',
        pre_script_id TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS test_suites (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        script_ids TEXT NOT NULL DEFAULT '[]',
        use_pre_script INTEGER DEFAULT 1,
        config TEXT DEFAULT '{}',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS scheduled_tasks (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        script_ids TEXT NOT NULL,
        name TEXT NOT NULL,
        cron_expression TEXT NOT NULL,
        enabled INTEGER DEFAULT 1,
        last_run DATETIME,
        next_run DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS executions (
        id TEXT PRIMARY KEY,
        script_id TEXT NOT NULL,
        status TEXT DEFAULT 'pending',
        start_time DATETIME,
        end_time DATETIME,
        duration INTEGER,
        result TEXT,
        error_message TEXT,
        screenshot_path TEXT,
        video_path TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS execution_steps (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL,
        step_number INTEGER NOT NULL,
        action TEXT NOT NULL,
        selector TEXT,
        value TEXT,
        status TEXT DEFAULT 'pending',
        error_message TEXT,
        screenshot_path TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS alerts (
        id TEXT PRIMARY KEY,
        execution_id TEXT NOT NULL,
        type TEXT NOT NULL,
        message TEXT NOT NULL,
        severity TEXT DEFAULT 'error',
        acknowledged INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS environments (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        name TEXT NOT NULL,
        base_url TEXT NOT NULL,
        is_default INTEGER DEFAULT 0,
        variables TEXT DEFAULT '{}',
        color TEXT DEFAULT '#3b82f6',
        sort_order INTEGER DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS project_members (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT DEFAULT 'member',
        invited_by TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(project_id, user_id)
      );
    `);
  }

  _runMigrations() {
    try {
      // 迁移1: 添加 user_id 到 projects
      const projectCols = this.prepare("PRAGMA table_info(projects)").all();
      if (!projectCols.some(col => col.name === 'user_id')) {
        console.log('迁移: 添加 user_id 列到 projects 表');
        this.exec('ALTER TABLE projects ADD COLUMN user_id TEXT');
      }
      
      // 迁移2: 添加执行配置到 scripts
      const scriptCols = this.prepare("PRAGMA table_info(scripts)").all();
      if (!scriptCols.some(col => col.name === 'step_interval')) {
        console.log('迁移: 添加执行配置列到 scripts 表');
        this.exec('ALTER TABLE scripts ADD COLUMN step_interval INTEGER DEFAULT 500');
        this.exec('ALTER TABLE scripts ADD COLUMN timeout INTEGER DEFAULT 30000');
        this.exec('ALTER TABLE scripts ADD COLUMN retry_count INTEGER DEFAULT 0');
      }
      
      // 迁移3: 添加执行配置到 executions
      const execCols = this.prepare("PRAGMA table_info(executions)").all();
      if (!execCols.some(col => col.name === 'step_interval')) {
        console.log('迁移: 添加执行配置列到 executions 表');
        this.exec('ALTER TABLE executions ADD COLUMN step_interval INTEGER DEFAULT 500');
        this.exec('ALTER TABLE executions ADD COLUMN timeout INTEGER DEFAULT 30000');
        this.exec('ALTER TABLE executions ADD COLUMN retry_count INTEGER DEFAULT 0');
      }
      
      // 迁移4: 将无主项目分配给第一个用户（如果只有一个用户）
      const orphanProjects = this.prepare("SELECT COUNT(*) as cnt FROM projects WHERE user_id IS NULL").get();
      if (orphanProjects && orphanProjects.cnt > 0) {
        const users = this.prepare("SELECT id FROM users LIMIT 1").all();
        if (users.length === 1) {
          console.log(`迁移: 将 ${orphanProjects.cnt} 个无主项目分配给用户 ${users[0].id}`);
          this.prepare("UPDATE projects SET user_id = ? WHERE user_id IS NULL").run(users[0].id);
        } else {
          console.log(`迁移: 发现 ${orphanProjects.cnt} 个无主项目，多用户环境下跳过自动分配`);
        }
      }
      
      // 迁移5: 添加 pre_script_id 到 project_settings
      const psCols = this.prepare("PRAGMA table_info(project_settings)").all();
      if (!psCols.some(col => col.name === 'pre_script_id')) {
        console.log('迁移: 添加 pre_script_id 列到 project_settings 表');
        this.exec('ALTER TABLE project_settings ADD COLUMN pre_script_id TEXT');
      }
      
      console.log('数据库迁移完成');
    } catch (error) {
      console.error('数据库迁移错误:', error.message);
    }
  }

  _startAutoSave() {
    // 每30秒自动保存数据库到文件
    setInterval(() => this.save(), 30000);
  }

  save() {
    if (this.db) {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(dbPath, buffer);
    }
  }

  exec(sql) {
    return this.db.run(sql);
  }

  prepare(sql) {
    const self = this;
    // 转换undefined为null，sql.js不支持undefined
    const normalizeParams = (params) => params.map(p => p === undefined ? null : p);
    
    return {
      run(...params) {
        try {
          const normalizedParams = normalizeParams(params);
          self.db.run(sql, normalizedParams);
          const changes = self.db.getRowsModified();
          self.save();
          return { changes };
        } catch (error) {
          console.error('数据库运行错误:', error.message, 'SQL:', sql.substring(0, 100));
          throw error;
        }
      },
      get(...params) {
        try {
          const normalizedParams = normalizeParams(params);
          const stmt = self.db.prepare(sql);
          stmt.bind(normalizedParams);
          if (stmt.step()) {
            const row = stmt.getAsObject();
            stmt.free();
            return row;
          }
          stmt.free();
          return undefined;
        } catch (error) {
          console.error('数据库查询错误:', error.message, 'SQL:', sql.substring(0, 100));
          throw error;
        }
      },
      all(...params) {
        try {
          const normalizedParams = normalizeParams(params);
          const results = [];
          const stmt = self.db.prepare(sql);
          stmt.bind(normalizedParams);
          while (stmt.step()) {
            results.push(stmt.getAsObject());
          }
          stmt.free();
          return results;
        } catch (error) {
          console.error('数据库查询错误:', error.message, 'SQL:', sql.substring(0, 100));
          throw error;
        }
      }
    };
  }
}

// 创建单例并导出初始化Promise
const dbWrapper = new DatabaseWrapper();
const dbReady = dbWrapper.init();

module.exports = dbWrapper;
module.exports.ready = dbReady;

@echo off
chcp 65001 >nul
title Playwright 测试自动化平台 - 安装

echo.
echo  ╔══════════════════════════════════════════════════════╗
echo  ║       Playwright 测试自动化平台 - 一键安装           ║
echo  ╚══════════════════════════════════════════════════════╝
echo.

:: 检查 Node.js
echo  [1/5] 检查 Node.js 环境...
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo  [错误] 未检测到 Node.js，请先安装: https://nodejs.org/
    pause
    exit /b 1
)
for /f "tokens=*" %%i in ('node --version') do echo         Node.js %%i 已安装

:: 安装服务端依赖
echo.
echo  [2/5] 安装服务端依赖...
cd /d "%~dp0"
call npm install --omit=dev
echo         服务端依赖安装完成

:: 安装客户端依赖
echo.
echo  [3/5] 安装客户端依赖...
cd /d "%~dp0client"
call npm install
echo         客户端依赖安装完成

:: 安装 Playwright Chromium 浏览器
echo.
echo  [4/5] 安装 Playwright 浏览器 (Chromium)...
cd /d "%~dp0"
call npx playwright install chromium
echo         浏览器安装完成

:: 构建前端
echo.
echo  [5/5] 构建前端资源...
cd /d "%~dp0client"
call npm run build
echo         前端构建完成

echo.
echo  ╔══════════════════════════════════════════════════════╗
echo  ║                   安装完成！                         ║
echo  ║                                                      ║
echo  ║   启动方式: 双击 start.bat                           ║
echo  ║   访问地址: http://localhost:3001                    ║
echo  ╚══════════════════════════════════════════════════════╝
echo.
pause

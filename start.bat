@echo off
chcp 65001 >nul
title Playwright 测试自动化平台 - 运行中

echo.
echo  ╔══════════════════════════════════════════════════════╗
echo  ║       Playwright 测试自动化平台 - 启动服务           ║
echo  ╚══════════════════════════════════════════════════════╝
echo.

:: 检查是否已安装依赖
if not exist "%~dp0node_modules" (
    echo  [提示] 首次运行，正在执行安装...
    call "%~dp0install.bat"
)

:: 检查前端是否已构建
if not exist "%~dp0client\dist\index.html" (
    echo  [提示] 前端未构建，正在构建...
    cd /d "%~dp0client"
    call npm run build
)

:: 启动服务器
cd /d "%~dp0"
echo  [启动] 正在启动服务器...
echo  [提示] 访问 http://localhost:3001
echo  [提示] 按 Ctrl+C 可停止服务
echo.
node server/index.js

pause

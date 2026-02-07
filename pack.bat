@echo off
chcp 65001 >nul
title Playwright 测试自动化平台 - 打包

echo.
echo  ╔══════════════════════════════════════════════════════╗
echo  ║       Playwright 测试自动化平台 - 打包发布           ║
echo  ╚══════════════════════════════════════════════════════╝
echo.

:: 设置变量
set PACK_NAME=playwright-test-platform-release
set PACK_DIR=%~dp0%PACK_NAME%

:: 清理旧包
if exist "%PACK_DIR%" rd /s /q "%PACK_DIR%"
if exist "%~dp0%PACK_NAME%.zip" del /f "%~dp0%PACK_NAME%.zip"

:: 先构建前端
echo  [1/5] 构建前端资源...
cd /d "%~dp0client"
call npm run build
if %errorlevel% neq 0 (
    echo  [错误] 前端构建失败
    pause
    exit /b 1
)
echo         前端构建完成

:: 创建打包目录
echo  [2/5] 创建打包目录...
cd /d "%~dp0"
mkdir "%PACK_DIR%"

:: 复制服务端
echo  [3/5] 复制服务端文件...
xcopy "%~dp0server" "%PACK_DIR%\server\" /E /I /Q /Y

:: 复制客户端（源码 + 构建产物）
echo  [4/5] 复制客户端文件...
mkdir "%PACK_DIR%\client"
xcopy "%~dp0client\dist" "%PACK_DIR%\client\dist\" /E /I /Q /Y
xcopy "%~dp0client\src" "%PACK_DIR%\client\src\" /E /I /Q /Y
copy "%~dp0client\index.html" "%PACK_DIR%\client\" /Y >nul
copy "%~dp0client\package.json" "%PACK_DIR%\client\" /Y >nul
copy "%~dp0client\vite.config.js" "%PACK_DIR%\client\" /Y >nul
copy "%~dp0client\tailwind.config.js" "%PACK_DIR%\client\" /Y >nul
copy "%~dp0client\postcss.config.js" "%PACK_DIR%\client\" /Y >nul

:: 复制根目录配置
echo  [5/5] 复制配置文件...
copy "%~dp0package.json" "%PACK_DIR%\" /Y >nul
copy "%~dp0install.bat" "%PACK_DIR%\" /Y >nul
copy "%~dp0start.bat" "%PACK_DIR%\" /Y >nul
copy "%~dp0README.md" "%PACK_DIR%\" /Y >nul

:: 压缩
echo.
echo  [打包] 正在压缩...
powershell -Command "Compress-Archive -Path '%PACK_DIR%\*' -DestinationPath '%~dp0%PACK_NAME%.zip' -Force"

if %errorlevel% equ 0 (
    rd /s /q "%PACK_DIR%"
    echo.
    echo  ╔══════════════════════════════════════════════════════╗
    echo  ║                   打包完成！                         ║
    echo  ║                                                      ║
    echo  ║   输出: %PACK_NAME%.zip                              ║
    echo  ║   部署: 解压后运行 install.bat 再运行 start.bat      ║
    echo  ╚══════════════════════════════════════════════════════╝
) else (
    echo  [错误] 压缩失败
)

echo.
pause

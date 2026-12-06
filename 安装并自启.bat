@echo off
chcp 65001 >nul
cd /d "%~dp0"

:: 检查 Node 是否配置好
where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [错误] 系统还找不到 node，请先配置好 Node 环境变量或重启电脑！
    pause
    exit /b
)

:: 1. 写入开机自启（直接用 node 运行入口 js 文件）
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_FILE=%STARTUP_DIR%\free-llm-autostart.vbs"

echo Set ws = CreateObject("WScript.Shell") > "%VBS_FILE%"
echo ws.CurrentDirectory = "%~dp0" >> "%VBS_FILE%"
echo ws.Run "node router/bin/free-llm.js start --daemon", 0, False >> "%VBS_FILE%"

echo [成功] 已设置开机静默自启！

:: 2. 立即启动服务并打开网页
node router/bin/free-llm.js start --daemon
start http://127.0.0.1:4000
pause

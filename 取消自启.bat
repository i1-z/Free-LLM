@echo off
chcp 65001 >nul

set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_FILE=%STARTUP_DIR%\free-llm-autostart.vbs"

if exist "%VBS_FILE%" (
    del /f /q "%VBS_FILE%"
    echo [成功] 已取消 free-llm 的开机自启动！
) else (
    echo [提示] 当前未设置 free-llm 开机自启动，无需取消。
)

pause

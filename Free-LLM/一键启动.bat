@echo off
chcp 65001 >nul
call free-llm start --daemon
start "" "http://127.0.0.1:4000"

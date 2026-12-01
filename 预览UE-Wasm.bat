@echo off
setlocal
chcp 65001 >nul
set "PYTHONIOENCODING=utf-8"
where py.exe >nul 2>&1
if errorlevel 1 goto python
py -3 -B "%~dp0scripts\serve-wasm.py" %*
goto done
:python
python -B "%~dp0scripts\serve-wasm.py" %*
:done
set "WASM_PREVIEW_RESULT=%ERRORLEVEL%"
if not "%WASM_PREVIEW_RESULT%"=="0" if "%~1"=="" pause
exit /b %WASM_PREVIEW_RESULT%

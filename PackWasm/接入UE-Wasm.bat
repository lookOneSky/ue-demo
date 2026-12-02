@echo off
setlocal
chcp 65001 >nul
set "PYTHONIOENCODING=utf-8"

set "SKIP_BUILD=0"
for %%A in (%*) do (
    if /I "%%~A"=="--check" set "SKIP_BUILD=1"
    if /I "%%~A"=="--uninstall" set "SKIP_BUILD=1"
    if /I "%%~A"=="--help" set "SKIP_BUILD=1"
    if /I "%%~A"=="-h" set "SKIP_BUILD=1"
)
if "%SKIP_BUILD%"=="1" goto install

pushd "%~dp0.."
call npm run build:wasm
set "WASM_INSTALL_RESULT=%ERRORLEVEL%"
popd
if not "%WASM_INSTALL_RESULT%"=="0" goto fail

:install
where py.exe >nul 2>&1
if errorlevel 1 goto python
py -3 -B "%~dp0install-wasm-demo.py" %*
goto done

:python
python -B "%~dp0install-wasm-demo.py" %*

:done
set "WASM_INSTALL_RESULT=%ERRORLEVEL%"

:fail
if not "%WASM_INSTALL_RESULT%"=="0" if "%~1"=="" pause
exit /b %WASM_INSTALL_RESULT%

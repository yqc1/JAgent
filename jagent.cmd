@echo off
setlocal EnableExtensions
pushd "%~dp0"
if defined JAGENT_JAVA_HOME set "JAVA_HOME=%JAGENT_JAVA_HOME%"
if not defined JAGENT_JAVA_HOME if exist "%USERPROFILE%\.jdks\21\bin\javac.exe" set "JAVA_HOME=%USERPROFILE%\.jdks\21"
set "JAVA=java.exe"
if defined JAVA_HOME set "JAVA=%JAVA_HOME%\bin\java.exe"
"%JAVA%" -version >nul 2>&1 || goto :missing
set "JAR=jagent-server\target\jagent-server-0.10.0-all.jar"
if exist "%~dp0jagent.jar" set "JAR=jagent.jar"
if not exist "%JAR%" (
  call mvnw.cmd -q -pl jagent-server -am -DskipTests package
  if errorlevel 1 goto :failed
)
if /I "%~1"=="desktop" if exist "desktop\package.json" goto :desktop
set "JAR=%CD%\%JAR%"
popd
"%JAVA%" "-Dstdout.encoding=UTF-8" "-Dstderr.encoding=UTF-8" -jar "%JAR%" %*
exit /b %errorlevel%
:desktop
if /I "%~2"=="--config" set "JAGENT_CONFIG=%~f3"
if /I "%~2"=="--verify-desktop" set "JAGENT_CHECK=--verify-desktop"
cd /D "%~dp0desktop"
if not exist "node_modules\.bin\vite.cmd" (
  call npm.cmd ci
  if errorlevel 1 goto :failed
)
call npm.cmd start -- %JAGENT_CHECK%
set "STATUS=%ERRORLEVEL%"
popd
exit /b %STATUS%
:missing
echo JAgent requires Java 21 or newer. Set JAGENT_JAVA_HOME. 1>&2
:failed
popd
exit /b 2

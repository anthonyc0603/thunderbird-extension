@echo off
echo Updating cassia-document-pipeline submodule...
git submodule update --remote local-app/vendor/cassia-document-pipeline
if %ERRORLEVEL% neq 0 (
    echo ERROR: submodule update failed
    exit /b 1
)

echo Installing Python dependencies...
pip install -r local-app/vendor/cassia-document-pipeline/requirements.txt
if %ERRORLEVEL% neq 0 (
    echo WARNING: pip install failed - check Python/pip is on your PATH
)

echo.
echo Submodule is now at commit:
git -C local-app/vendor/cassia-document-pipeline rev-parse --short HEAD

echo.
echo Done. Commit the updated submodule pointer with:
echo   git add local-app/vendor/cassia-document-pipeline
echo   git commit -m "Update cassia-document-pipeline submodule"

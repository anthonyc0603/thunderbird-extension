const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const EXTRACT_SCRIPT = path.join(
  __dirname, '..', '..', 'vendor', 'cassia-document-pipeline', 'extract.py'
);

// Use venv python if available, otherwise fall back to system python
function getPythonExecutable() {
  const venvPython = path.join(
    __dirname, '..', '..', 'vendor', 'cassia-document-pipeline', 'venv',
    process.platform === 'win32' ? 'Scripts\\python.exe' : 'bin/python'
  );
  if (fs.existsSync(venvPython)) return venvPython;
  return process.platform === 'win32' ? 'python' : 'python3';
}

/**
 * Run extract.py on a given file. Resolves with the parsed DocumentResult
 * object and the path to the written .extract.json file.
 * Defaults match the recommended CLI invocation: engine=auto, vision-provider=gemini, accelerator=auto.
 */
function extractDocument(filePath, options = {}) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(filePath)) {
      return reject(new Error(`File not found: ${filePath}`));
    }

    const python = getPythonExecutable();

    const engine = options.engine || 'auto';
    const visionProvider = options.visionProvider || 'gemini';
    const accelerator = options.accelerator || 'auto';

    const args = [EXTRACT_SCRIPT, filePath,
      '--engine', engine,
      '--vision-provider', visionProvider,
      '--accelerator', accelerator,
    ];
    if (options.noVision)  args.push('--no-vision');
    if (options.model)     args.push('--model', options.model);
    if (options.dpi)       args.push('--dpi', String(options.dpi));

    // Pass API keys from runtime environment into the child process
    const env = {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PYTHONIOENCODING: 'utf-8',
    };

    const child = spawn(python, args, {
      cwd: path.join(__dirname, '..', '..', 'vendor', 'cassia-document-pipeline'),
      env,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });

    child.on('error', (err) => {
      reject(new Error(`Failed to start Python: ${err.message}`));
    });

    child.on('close', (code) => {
      const outputPath = filePath.replace(/(\.[^.]+)$/, '.extract.json');

      if (code !== 0) {
        try {
          const parsed = JSON.parse(stdout.trim());
          if (parsed.error) return reject(new Error(parsed.error));
        } catch {}
        return reject(new Error(stderr.trim() || `extract.py exited with code ${code}`));
      }

      // extract.py writes the JSON file itself; stdout contains the same JSON.
      // If stdout is empty (e.g. future change), fall back to reading the output file.
      const raw = stdout.trim();
      if (!raw) {
        return resolve({ result: null, outputPath });
      }

      let result;
      try {
        result = JSON.parse(raw);
      } catch {
        return reject(new Error('extract.py produced non-JSON output'));
      }

      resolve({ result, outputPath });
    });
  });
}

module.exports = { extractDocument };

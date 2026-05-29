const fs = require('fs/promises');
const path = require('path');
const { runtime } = require('../runtime');

function resolveStartDirectory(currentDirectory) {
  const os = require('os');
  const raw = (currentDirectory || '').trim();

  if (!raw) {
    return os.homedir();
  }

  if (raw === '~') {
    return os.homedir();
  }

  if (raw.startsWith('~/')) {
    return path.join(os.homedir(), raw.slice(2));
  }

  return path.resolve(raw);
}

function resolveVaultDirectory(vaultDirectoryInput) {
  const requestVault = (vaultDirectoryInput || '').trim();
  const candidate = requestVault || runtime.clientSettings.vaultDirectory;

  if (!candidate) {
    return null;
  }

  return resolveStartDirectory(candidate);
}

function sanitizeTopicFileName(topicName) {
  const raw = (topicName || '').trim();
  if (!raw) {
    return null;
  }

  const base = path.basename(raw);
  let safe = base.replace(/\s+/g, ' ').trim();

  if (!safe.toLowerCase().endsWith('.md')) {
    safe = `${safe}.md`;
  }

  if (!/^[A-Za-z0-9._ -]+\.md$/.test(safe)) {
    return null;
  }

  return safe;
}

function topicsDirectoryForVault(vaultDirectory) {
  return path.join(vaultDirectory, 'topics');
}

async function listTopics(vaultDirectoryInput) {
  const vaultDirectory = resolveVaultDirectory(vaultDirectoryInput);
  if (!vaultDirectory) {
    throw new Error('vault directory is not set');
  }

  const topicsDirectory = topicsDirectoryForVault(vaultDirectory);
  await fs.mkdir(topicsDirectory, { recursive: true });

  const entries = await fs.readdir(topicsDirectory, { withFileTypes: true });
  const topics = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.md'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  return { topics, topicsDirectory };
}

async function readTopic(vaultDirectoryInput, topicFileInput) {
  const vaultDirectory = resolveVaultDirectory(vaultDirectoryInput);
  const topicFile = sanitizeTopicFileName(topicFileInput);

  if (!vaultDirectory) {
    throw new Error('vault directory is not set');
  }

  if (!topicFile) {
    throw new Error('invalid topic file name');
  }

  const topicsDirectory = topicsDirectoryForVault(vaultDirectory);
  const topicPath = path.join(topicsDirectory, topicFile);
  const content = await fs.readFile(topicPath, 'utf8');

  return { topicFile, content };
}

async function saveTopic(vaultDirectoryInput, topicFileInput, contentInput) {
  const vaultDirectory = resolveVaultDirectory(vaultDirectoryInput);
  const topicFile = sanitizeTopicFileName(topicFileInput);
  const content = typeof contentInput === 'string' ? contentInput : '';

  if (!vaultDirectory) {
    throw new Error('vault directory is not set');
  }

  if (!topicFile) {
    throw new Error('invalid topic file name');
  }

  const topicsDirectory = topicsDirectoryForVault(vaultDirectory);
  await fs.mkdir(topicsDirectory, { recursive: true });

  const topicPath = path.join(topicsDirectory, topicFile);
  await fs.writeFile(topicPath, content, 'utf8');

  return { topicFile };
}

async function createTopic(vaultDirectoryInput, topicNameInput) {
  const vaultDirectory = resolveVaultDirectory(vaultDirectoryInput);
  const topicFile = sanitizeTopicFileName(topicNameInput);

  if (!vaultDirectory) {
    throw new Error('vault directory is not set');
  }

  if (!topicFile) {
    throw new Error('invalid topic name');
  }

  const topicsDirectory = topicsDirectoryForVault(vaultDirectory);
  await fs.mkdir(topicsDirectory, { recursive: true });

  const topicPath = path.join(topicsDirectory, topicFile);
  const exists = await fs.access(topicPath).then(() => true).catch(() => false);
  if (exists) {
    throw new Error('topic already exists');
  }

  await fs.writeFile(topicPath, `# ${topicFile.replace(/\.md$/i, '')}\n\n`, 'utf8');
  return { topicFile };
}

module.exports = {
  resolveStartDirectory,
  listTopics,
  readTopic,
  saveTopic,
  createTopic
};

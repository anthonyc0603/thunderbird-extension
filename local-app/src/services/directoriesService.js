const fs = require('fs/promises');
const path = require('path');
const { resolveStartDirectory } = require('./topicsService');

async function listDirectories(currentDirectoryInput) {
  const currentDirectory = resolveStartDirectory(currentDirectoryInput);
  const stats = await fs.stat(currentDirectory);

  if (!stats.isDirectory()) {
    throw new Error('currentDirectory is not a directory');
  }

  const entries = await fs.readdir(currentDirectory, { withFileTypes: true });
  const directories = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({
      name: entry.name,
      path: path.join(currentDirectory, entry.name)
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    currentDirectory,
    directories
  };
}

module.exports = {
  listDirectories
};

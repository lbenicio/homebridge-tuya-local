#!/usr/bin/env node

const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')

const isNodeModulesBin = (entry) => {
  const parts = path.resolve(entry).split(path.sep)
  return parts.at(-1) === '.bin' && parts.at(-2) === 'node_modules'
}

const executableName = process.platform === 'win32' ? 'npm.cmd' : 'npm'
const npmPath = (process.env.PATH || '')
  .split(path.delimiter)
  .filter((entry) => entry && !isNodeModulesBin(entry))
  .map((entry) => path.join(entry, executableName))
  .find((candidate) => fs.existsSync(candidate))

if (!npmPath) {
  process.stderr.write('Could not find the system npm executable.\n')
  process.exit(1)
}

const result = spawnSync(npmPath, process.argv.slice(2), {
  env: process.env,
  shell: process.platform === 'win32',
  stdio: 'inherit',
})

if (result.error) {
  process.stderr.write(`${result.error.message}\n`)
  process.exit(1)
}

process.exit(result.status ?? 1)

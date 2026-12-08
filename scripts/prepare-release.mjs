import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'

const [releaseVersion, releaseNotesPath] = process.argv.slice(2)
const stableVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/

function parseVersion(version) {
  const match = stableVersionPattern.exec(version || '')
  if (!match) {
    throw new Error(`Release version must be a stable SemVer version such as 2.1.3; received "${version}".`)
  }
  return match.slice(1).map(Number)
}

function compareVersions(left, right) {
  for (let index = 0; index < left.length; index++) {
    if (left[index] !== right[index]) return left[index] - right[index]
  }
  return 0
}

function readSection(lines, name, dated = false) {
  const escapedName = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const date = dated ? '(?:\\s+-\\s+\\d{4}-\\d{2}-\\d{2})?' : ''
  const headerPattern = new RegExp(`^## \\[${escapedName}\\]${date}\\s*$`)
  const start = lines.findIndex((line) => headerPattern.test(line))
  if (start === -1) return undefined

  const end = lines.findIndex((line, index) => index > start && /^## \[[^\]]+\]/.test(line))
  const stop = end === -1 ? lines.length : end
  const header = lines[start]
  const body = lines
    .slice(start + 1, stop)
    .join('\n')
    .trim()
  return { start, end, header, body }
}

if (!releaseVersion || !releaseNotesPath) {
  throw new Error('Usage: node scripts/prepare-release.mjs <version> <release-notes-file>')
}

const targetParts = parseVersion(releaseVersion)
const packageJson = JSON.parse(readFileSync('package.json', 'utf8'))
const lockfile = JSON.parse(readFileSync('package-lock.json', 'utf8'))
const packageRoot = lockfile.packages?.['']

if (!packageRoot || packageJson.version !== lockfile.version || packageJson.version !== packageRoot.version) {
  throw new Error('package.json and package-lock.json versions must match before a release.')
}

const currentParts = parseVersion(packageJson.version)
if (compareVersions(targetParts, currentParts) < 0) {
  throw new Error(`Release version ${releaseVersion} is lower than the current package version ${packageJson.version}.`)
}

const changelogPath = 'CHANGELOG.md'
const changelog = readFileSync(changelogPath, 'utf8')
const lines = changelog.split(/\r?\n/)
const existingRelease = readSection(lines, releaseVersion, true)
let releaseNotes

if (existingRelease) {
  if (!existingRelease.body) throw new Error(`CHANGELOG.md has no notes under [${releaseVersion}].`)
  releaseNotes = `${existingRelease.header}\n\n${existingRelease.body}\n`
} else {
  if (compareVersions(targetParts, currentParts) === 0) {
    throw new Error(`Version ${releaseVersion} is already current but has no dated changelog section.`)
  }

  const unreleased = readSection(lines, 'Unreleased')
  if (!unreleased) throw new Error('CHANGELOG.md must contain a "## [Unreleased]" section.')
  if (!unreleased.body) throw new Error('Add release notes under "## [Unreleased]" before publishing.')

  const date = new Date().toISOString().slice(0, 10)
  const header = `## [${releaseVersion}] - ${date}`
  const preceding = lines
    .slice(0, unreleased.start + 1)
    .join('\n')
    .replace(/\s+$/, '')
  const historical = unreleased.end === -1 ? '' : lines.slice(unreleased.end).join('\n').replace(/^\s+/, '')
  const updatedChangelog = [preceding, `${header}\n\n${unreleased.body}`, historical].filter(Boolean).join('\n\n').replace(/\n*$/, '\n')
  writeFileSync(changelogPath, updatedChangelog)
  releaseNotes = `${header}\n\n${unreleased.body}\n`
}

packageJson.version = releaseVersion
lockfile.version = releaseVersion
packageRoot.version = releaseVersion
writeFileSync('package.json', `${JSON.stringify(packageJson, null, 2)}\n`)
writeFileSync('package-lock.json', `${JSON.stringify(lockfile, null, 2)}\n`)
writeFileSync(releaseNotesPath, releaseNotes)

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `version=${releaseVersion}\npackage_name=${packageJson.name}\n`)
}

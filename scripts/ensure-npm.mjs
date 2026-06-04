import { execSync, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const packageManager = pkg.packageManager

if (!packageManager?.startsWith('npm@')) {
  process.exit(0)
}

const requiredVersion = packageManager.slice('npm@'.length)
const currentVersion = process.env.npm_config_user_agent?.match(/npm\/([\d.]+)/)?.[1]

execSync('corepack enable', { stdio: 'inherit' })

if (currentVersion === requiredVersion || process.env.CODEVIZ_NPM_REEXEC === '1') {
  process.exit(0)
}

console.log(
  `\n→ Switching to npm@${requiredVersion} (Corepack). Re-running install…\n`,
)

const npmCommand = process.env.npm_command === 'ci' ? 'ci' : 'install'

const result = spawnSync('corepack', ['npm', npmCommand], {
  stdio: 'inherit',
  env: { ...process.env, CODEVIZ_NPM_REEXEC: '1' },
})

process.exit(result.status ?? 1)

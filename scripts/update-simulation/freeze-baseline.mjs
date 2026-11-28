import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { freezeUpdateSimulationBaseline } from './baseline.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
try {
  if (process.argv.length !== 3) throw new Error('用法：pnpm exec node scripts/update-simulation/freeze-baseline.mjs <新的冻结目录>')
  // 使用构建时记录，避免升级依赖后把旧包误标为新运行时。
  const fixture = JSON.parse(await readFile(path.join(root, 'release/update-simulation/fixture.json'), 'utf8'))
  await freezeUpdateSimulationBaseline({
    source: path.join(root, 'release/update-simulation/baseline'), destination: path.resolve(process.argv[2]),
    runtime: fixture.baseline_runtime,
  })
  console.log('已冻结隔离基线及源码、运行时版本和 SHA-256 清单')
} catch (error) { console.error(error.message); process.exitCode = 1 }

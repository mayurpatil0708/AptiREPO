import { randomBytes, scryptSync } from 'node:crypto'

const arg = process.argv[2]

if (arg === '--secret') {
  console.log(randomBytes(32).toString('hex'))
  process.exit(0)
}

if (!arg) {
  console.error('Usage:')
  console.error('  node scripts/hash-password.mjs --secret')
  console.error('  node scripts/hash-password.mjs "<password>"')
  process.exit(1)
}

const salt = randomBytes(16)
const derived = scryptSync(arg, salt, 32)
console.log(`scrypt:${salt.toString('hex')}:${derived.toString('hex')}`)

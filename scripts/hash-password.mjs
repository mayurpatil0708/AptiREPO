import { randomBytes, scryptSync } from 'node:crypto'
import { readFileSync } from 'node:fs'

const arg = process.argv[2]

if (arg === '--secret') {
  console.log(randomBytes(32).toString('hex'))
  process.exit(0)
}

let password = arg
if (arg === '--stdin') {
  password = readFileSync(0, 'utf8').replace(/\r?\n$/, '')
}

if (!password) {
  console.error('Usage:')
  console.error('  node scripts/hash-password.mjs --secret')
  console.error('  printf "%s" "<password>" | node scripts/hash-password.mjs --stdin')
  console.error('  node scripts/hash-password.mjs "<password>"')
  process.exit(1)
}

const salt = randomBytes(16)
const derived = scryptSync(password, salt, 32)
console.log(`scrypt:${salt.toString('hex')}:${derived.toString('hex')}`)

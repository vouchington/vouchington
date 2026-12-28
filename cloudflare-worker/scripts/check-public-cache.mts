import { checkPublicCache } from './sample-public-cache.mts'

const samples = await checkPublicCache(new URL(process.argv[2] ?? 'https://voucha.ai'))
console.log(JSON.stringify(samples))
if (samples.some(sample => !sample.passed)) process.exitCode = 1

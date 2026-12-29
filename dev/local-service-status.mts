import { services, type Service } from './local-services.mts'

function missingSettings(
  service: Service,
  env: NodeJS.ProcessEnv,
  set: (key: string) => boolean,
): string[] {
  const { keys, aws, storage } = service
  const sharedAws = set('AWS_ACCESS_KEY_ID') && set('AWS_SECRET_ACCESS_KEY')
  const missing =
    service.analytics && env.ANALYTICS_BACKEND !== 'firehose'
      ? ['ANALYTICS_BACKEND=firehose']
      : keys.filter(key => !set(key))
  if (storage === 'real-only' && env.LOCAL_S3 !== 'real') missing.unshift('LOCAL_S3=real')
  if (aws && !sharedAws) {
    missing.push(
      ...[`${aws}_AWS_ACCESS_KEY_ID`, `${aws}_AWS_SECRET_ACCESS_KEY`].filter(key => !set(key)),
    )
  }
  return missing
}

export function localServiceStatus(env: NodeJS.ProcessEnv, mode: string | undefined): string {
  const set = (key: string) => Boolean(env[key]?.trim())
  const configured: string[] = []
  const standIns: string[] = []
  const keyless: string[] = []
  const gaps: string[] = []
  for (const service of services) {
    const { name, keys, aws, storage, fallback, alternative, fallbackUnlessPrefix } = service
    const webStorage = mode === 'web' && storage === 'emulated'
    if (webStorage && env.LOCAL_S3 !== 'real') {
      standIns.push(name)
      continue
    }
    if (service.analytics && env.ANALYTICS_BACKEND === 'local') {
      standIns.push(`${name} (local files)`)
      continue
    }
    const missing = missingSettings(service, env, set)
    if (fallback === 'personal') {
      gaps.push(`${name}: not set up (optional) — supply a personal eval key`)
    } else if (fallback === 'direct' && missing.length) {
      keyless.push(`${name} (direct)`)
    } else if (
      fallback === 'stand-in' &&
      (fallbackUnlessPrefix
        ? !Object.keys(env).some(key => key.startsWith(fallbackUnlessPrefix) && set(key))
        : missing.length)
    ) {
      standIns.push(name)
    } else if (!keys.length && !aws) {
      keyless.push(name)
    } else if (!missing.length || (alternative && set(alternative))) {
      configured.push(name)
    } else {
      const required =
        service.required || (webStorage && missing.some(key => key.startsWith('S3_BUCKET_')))
      gaps.push(`${name}: not set up${required ? '' : ' (optional)'} — ${missing.join(' ')}`)
    }
  }
  return [
    'Local services (environment only, see docs/development/local-services.md)',
    `Configured: ${configured.join(', ') || 'none'}`,
    `Stand-ins: ${standIns.join(', ') || 'none'}`,
    `No key needed: ${keyless.join(', ') || 'none'}`,
    ...gaps,
  ].join('\n')
}

if (import.meta.main) console.log(localServiceStatus(process.env, process.argv[2]))

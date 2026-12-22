import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join, resolve } from 'node:path'

const script = resolve('.github/actions/download-artifact/download-artifact.sh')
const roots: string[] = []

type Fixture = { id: number; name: string; content: string; digest?: string | null }

/** Builds a fake `curl` that serves the artifact list and zip archives from disk. */
export function setup(artifacts: Fixture[], hiddenListCalls = 0) {
  const root = mkdtempSync(join(tmpdir(), 'download-artifact-action-'))
  roots.push(root)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const served = artifacts.map(artifact => {
    const dir = join(root, `src-${artifact.id}`)
    mkdirSync(dir)
    writeFileSync(join(dir, 'file.txt'), artifact.content)
    const zip = join(root, `${artifact.id}.zip`)
    const made = spawnSync('zip', ['-q', '-j', zip, join(dir, 'file.txt')])
    if (made.status !== 0) throw new Error('zip is required for this test')
    const digest = `sha256:${createHash('sha256').update(readFileSync(zip)).digest('hex')}`
    return {
      id: artifact.id,
      name: artifact.name,
      expired: false,
      digest: artifact.digest === undefined ? digest : artifact.digest,
    }
  })
  writeFileSync(join(root, 'list.json'), JSON.stringify({ artifacts: served }))
  // The first `hiddenListCalls` listings omit the last artifact, like a listing that lags an upload.
  writeFileSync(join(root, 'lagging.json'), JSON.stringify({ artifacts: served.slice(0, -1) }))
  const curl = `#!/usr/bin/env bash
echo "$@" >> "${root}/curl.log"
out=''; url=''; resume=false
while [ $# -gt 0 ]; do
  case "$1" in
    -o|--output) out="$2"; shift 2;;
    --continue-at) [ "$2" = '-' ] || exit 2; resume=true; shift 2;;
    http*) url="$1"; shift;;
    *) shift;;
  esac
done
count_request() {
  n=0
  if [[ -f "$1" ]]; then read -r n < "$1"; fi
  n=$((n + 1))
  echo "$n" > "$1"
}
case "$url" in
  *"/artifacts?"*)
    count_request "${root}/list.count"
    if [ $n -le ${hiddenListCalls} ]; then cp "${root}/lagging.json" "$out"; else cp "${root}/list.json" "$out"; fi;;
  *"/zip")
    id="\${url%/zip}"
    count_request "${root}/zip.count"
    status=200
    if [[ -f "${root}/zip.statuses" ]]; then
      # Repeat the last response when the sequence runs out.
      i=0
      while read -r response; do
        status=$response
        (( ++i == n )) && break
      done < "${root}/zip.statuses"
    fi
    zip="${root}/\${id##*/}.zip"
    [ -e "${root}/zip-\${id##*/}.status" ] && status=$(cat "${root}/zip-\${id##*/}.status")
    case "$status" in
      stall)
        if [ "$resume" = true ]; then printf 206; else head -c 64 "$zip" > "$out"; printf 200; fi
        exit 28;;
      206)
        [ "$resume" = true ] && [ -s "$out" ] || exit 2
        offset=$(wc -c < "$out")
        tail -c "+$((offset + 1))" "$zip" >> "$out";;
      200) [ "$resume" = false ] || { printf 200; exit 33; }
      cp "$zip" "$out"
      if [ -e "${root}/corrupt-first" ] && [ $n -eq 1 ]; then echo corrupt >> "$out"; fi
      if [ -e "${root}/corrupt-always" ]; then echo corrupt >> "$out"; fi;; esac
    printf '%s' "$status";;
esac
`
  writeFileSync(join(bin, 'curl'), curl, { mode: 0o755 })
  return { root, bin }
}

export function run(root: string, bin: string, env: Record<string, string>) {
  return spawnSync('/bin/bash', [script], {
    encoding: 'utf8',
    cwd: root,
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`,
      GH_TOKEN: 'token',
      CI_DOWNLOAD_BACKOFF_SECONDS: '0',
      ARTIFACT_REPOSITORY: 'owner/repo',
      ARTIFACT_RUN_ID: '1',
      ARTIFACT_PATH: join(root, 'out'),
      ...env,
    },
  })
}

export function cleanup() {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
}

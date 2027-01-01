import { open } from 'node:fs/promises'
import factory from 'mediainfo.js'

export async function inspectMedia(path: string) {
  await using file = await open(path, 'r')
  const size = (await file.stat()).size
  const parser = await factory()
  let budget = 32 * 1024 * 1024
  const result = await parser.analyzeData(size, async (length, offset) => {
    if (length > 1048576 || (budget -= length) < 0) throw new Error('Probe budget exceeded')
    const bytes = Buffer.alloc(length)
    const read = await file.read(bytes, 0, length, offset)
    return bytes.subarray(0, read.bytesRead)
  })
  const tracks = result.media?.track ?? []
  const general = tracks.find(t => t['@type'] === 'General')
  const audio = tracks.filter(t => t['@type'] === 'Audio')
  const video = tracks.filter(t => t['@type'] === 'Video')
  const a = audio[0]
  const v = video[0]
  const seconds = Math.max(...tracks.map(t => ('Duration' in t ? (t.Duration ?? 0) : 0)))
  const rotated = Math.abs(Number(v?.Rotation ?? 0)) % 180 === 90
  let type
  if (
    audio.length === 1 &&
    Number(a.Channels) > 0 &&
    Number(a.SamplingRate) > 0 &&
    Number(a.Duration) > 0 &&
    !video.length
  ) {
    if (general?.Format === 'Wave' && a.Format === 'PCM') type = 'audio/wav'
    if (general?.Format === 'MPEG Audio' && a.Format_Profile === 'Layer 3') type = 'audio/mpeg'
    if (
      general?.Format === 'MPEG-4' &&
      general.Format_Profile !== 'QuickTime' &&
      a.Format === 'AAC'
    )
      type = 'audio/mp4'
  }
  if (
    general?.Format === 'MPEG-4' &&
    video.length === 1 &&
    ['AVC', 'HEVC'].includes(v.Format ?? '') &&
    Number(v.Duration) > 0 &&
    Number(v.FrameCount) > 0 &&
    audio.length <= 1 &&
    (!a || (a.Format === 'AAC' && Number(a.Channels) > 0))
  ) {
    type = general.Format_Profile === 'QuickTime' ? 'video/quicktime' : 'video/mp4'
  }
  parser.close()
  return {
    type,
    seconds,
    audio: !!a,
    width: rotated ? v?.Height : v?.Width,
    height: rotated ? v?.Width : v?.Height,
  }
}
if (import.meta.main) {
  const metadata = await inspectMedia(process.argv[2]!)
  console.log(JSON.stringify(metadata))
}

/**
 * Makes a talking-head test clip on this machine, so footage tests need no file from outside the repo:
 * Windows speech (System.Speech) with fillers, pauses and a retake, muxed over a 1080x1920 test pattern.
 *   import { makeTalk } from './make-talk.mjs'; makeTalk(join(media, 'talk.mp4'))
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const TALK_LINES = [
  'Um, everyone wants the moment.',
  'Nobody talks about the work.',
  'Success looks sudden from the outside.',
  'Success looks sudden, but it took years.',
  'You know, it took a thousand quiet mornings.',
  'Uh, early alarms and empty rooms.',
  'Small steps, every single day.',
  'So start today, and keep going.'
]

export function makeTalk(out) {
  if (existsSync(out)) return out
  mkdirSync(dirname(out), { recursive: true })
  const wav = out.replace(/\.mp4$/i, '.wav')
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="en-US">${TALK_LINES.map((l, i) => `${l}<break time="${i % 2 ? 900 : 450}ms"/>`).join('')}</speak>`
  const ssmlFile = `${wav}.ssml`
  writeFileSync(ssmlFile, ssml)
  const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = 0; $s.SetOutputToWaveFile('${wav.replaceAll("'", "''")}'); $s.SpeakSsml([IO.File]::ReadAllText('${ssmlFile.replaceAll("'", "''")}')); $s.Dispose()`
  execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'pipe' })
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30', '-i', wav, '-shortest',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', out])
  return out
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) console.log(makeTalk(process.argv[2] ?? join(process.cwd(), '.e2e', 'media', 'talk.mp4')))

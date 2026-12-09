/**
 * A minimal ZIP writer for delivery folders (V4). Files are stored, not compressed: videos and images are
 * compressed already, and storing keeps a large delivery quick and memory-light (each file is read in 1 MB
 * pieces, twice: once for its checksum, once to copy). Archives over 4 GB are refused (no ZIP64).
 */
import { open, readdir, rm, stat } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { join, relative, sep } from 'node:path'

const CHUNK = 1 << 20
const LIMIT = 0xffff_fffe

async function walk(root: string, dir = root): Promise<string[]> {
  const out: string[] = []
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...await walk(root, full))
    else if (entry.isFile()) out.push(full)
  }
  return out.sort()
}

/** DOS date and time for the ZIP headers. */
function dosTime(date: Date): { time: number; date: number } {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()
  }
}

/** Zips every file under `folder` into `target`, with paths relative to the folder. Returns the file count. */
export async function zipFolder(folder: string, target: string): Promise<number> {
  const files = await walk(folder)
  let total = 0
  for (const f of files) total += (await stat(f)).size
  if (total > LIMIT) throw new Error('The delivery is over 4 GB, too large for a simple zip. Send the folder instead.')
  const out = await open(target, 'w')
  const central: Buffer[] = []
  let offset = 0
  try {
    const buffer = Buffer.alloc(CHUNK)
    for (const file of files) {
      const info = await stat(file)
      const name = Buffer.from(relative(folder, file).split(sep).join('/'), 'utf8')
      const { time, date } = dosTime(info.mtime)
      const input = await open(file, 'r')
      try {
        let crc = 0
        for (let pos = 0; ;) {
          const { bytesRead } = await input.read(buffer, 0, CHUNK, pos)
          if (!bytesRead) break
          crc = crc32(buffer.subarray(0, bytesRead), crc)
          pos += bytesRead
        }
        const local = Buffer.alloc(30)
        local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6) // UTF-8 names
        local.writeUInt16LE(0, 8); local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12)
        local.writeUInt32LE(crc >>> 0, 14); local.writeUInt32LE(info.size, 18); local.writeUInt32LE(info.size, 22)
        local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28)
        await out.write(local); await out.write(name)
        for (let pos = 0; ;) {
          const { bytesRead } = await input.read(buffer, 0, CHUNK, pos)
          if (!bytesRead) break
          await out.write(buffer.subarray(0, bytesRead))
          pos += bytesRead
        }
        const entry = Buffer.alloc(46)
        entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); entry.writeUInt16LE(20, 6); entry.writeUInt16LE(0x0800, 8)
        entry.writeUInt16LE(0, 10); entry.writeUInt16LE(time, 12); entry.writeUInt16LE(date, 14)
        entry.writeUInt32LE(crc >>> 0, 16); entry.writeUInt32LE(info.size, 20); entry.writeUInt32LE(info.size, 24)
        entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42)
        central.push(entry, name)
        offset += 30 + name.length + info.size
      } finally { await input.close() }
    }
    const directory = Buffer.concat(central)
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10)
    end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16)
    await out.write(directory); await out.write(end)
  } catch (error) {
    await out.close()
    await rm(target, { force: true })
    throw error
  }
  await out.close()
  return files.length
}

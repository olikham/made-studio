/**
 * A minimal ZIP writer for delivery folders (V4). Files are stored, not compressed: videos and images are
 * compressed already, and storing keeps a large delivery quick and memory-light (each file is read in 1 MB
 * pieces, twice: once for its checksum, once to copy). Archives over 4 GB are refused (no ZIP64).
 */
import { mkdir, open, readdir, rm, stat } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'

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

/** Every file under `root`, with its name in a zip (forward slashes, under `prefix`), skipping what `skip` refuses. */
export async function folderEntries(root: string, prefix = '', skip: (rel: string) => boolean = () => false): Promise<ZipEntry[]> {
  return (await walk(root))
    .map((file) => ({ file, name: prefix + relative(root, file).split(sep).join('/') }))
    .filter((e) => !skip(e.name.slice(prefix.length)))
}

export interface ZipEntry { file: string; name: string }

/** Zips every file under `folder` into `target`, with paths relative to the folder. Returns the file count. */
export async function zipFolder(folder: string, target: string): Promise<number> {
  return zipEntries(await folderEntries(folder), target, 'The delivery is over 4 GB, too large for a simple zip. Send the folder instead.')
}

/** Writes the given files into one stored zip. Returns the file count. */
export async function zipEntries(entries: ZipEntry[], target: string, tooLarge = 'That is over 4 GB, too large for a simple zip.'): Promise<number> {
  const files = entries
  let total = 0
  for (const f of files) total += (await stat(f.file)).size
  if (total > LIMIT || files.length > 0xfffe) throw new Error(tooLarge)
  const out = await open(target, 'w')
  const central: Buffer[] = []
  let offset = 0
  try {
    const buffer = Buffer.alloc(CHUNK)
    for (const { file, name: entryName } of files) {
      const info = await stat(file)
      const name = Buffer.from(entryName, 'utf8')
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

// ---------------------------------------------------------------- reading (W4 restore)

export interface ZipItem { name: string; size: number; crc: number; offset: number; method: number }

/** Lists a zip's entries from its central directory. */
export async function readZip(path: string): Promise<ZipItem[]> {
  const file = await open(path, 'r')
  try {
    const { size } = await file.stat()
    const tail = Buffer.alloc(Math.min(size, 22 + 0xffff))
    await file.read(tail, 0, tail.length, size - tail.length)
    let at = -1
    for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { at = i; break }
    if (at < 0) throw new Error('That file is not a zip, or it is damaged.')
    const count = tail.readUInt16LE(at + 10), length = tail.readUInt32LE(at + 12), start = tail.readUInt32LE(at + 16)
    const directory = Buffer.alloc(length)
    await file.read(directory, 0, length, start)
    const items: ZipItem[] = []
    for (let pos = 0, n = 0; n < count; n++) {
      if (directory.readUInt32LE(pos) !== 0x02014b50) throw new Error('The zip directory is damaged.')
      const nameLength = directory.readUInt16LE(pos + 28), extra = directory.readUInt16LE(pos + 30), comment = directory.readUInt16LE(pos + 32)
      items.push({
        method: directory.readUInt16LE(pos + 10), crc: directory.readUInt32LE(pos + 16), size: directory.readUInt32LE(pos + 24),
        offset: directory.readUInt32LE(pos + 42), name: directory.subarray(pos + 46, pos + 46 + nameLength).toString('utf8')
      })
      pos += 46 + nameLength + extra + comment
    }
    return items
  } finally { await file.close() }
}

/** A name that stays inside the folder it is unpacked into: no drive, no root, no "..". */
export function safeEntryName(name: string): boolean {
  if (!name || name.includes('\\') || name.includes('\0') || isAbsolute(name) || /^[a-z]:/i.test(name) || name.startsWith('/')) return false
  return !name.split('/').some((part) => part === '..')
}

/** The bytes of one entry, checked against its checksum. Only stored entries (what zipEntries writes). */
export async function readEntry(path: string, item: ZipItem): Promise<Buffer> {
  const chunks: Buffer[] = []
  await copyEntry(path, item, (chunk) => { chunks.push(Buffer.from(chunk)) })
  return Buffer.concat(chunks)
}

async function copyEntry(path: string, item: ZipItem, write: (chunk: Buffer) => void | Promise<void>): Promise<void> {
  if (item.method !== 0) throw new Error(`${item.name} is compressed; only zips Made Studio wrote can be restored.`)
  const file = await open(path, 'r')
  try {
    const head = Buffer.alloc(30)
    await file.read(head, 0, 30, item.offset)
    if (head.readUInt32LE(0) !== 0x04034b50) throw new Error(`The zip entry ${item.name} is damaged.`)
    let pos = item.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28)
    const end = pos + item.size
    const buffer = Buffer.alloc(CHUNK)
    let crc = 0
    while (pos < end) {
      const { bytesRead } = await file.read(buffer, 0, Math.min(CHUNK, end - pos), pos)
      if (!bytesRead) throw new Error(`The zip ends early inside ${item.name}.`)
      const chunk = buffer.subarray(0, bytesRead)
      crc = crc32(chunk, crc)
      await write(chunk)
      pos += bytesRead
    }
    if ((crc >>> 0) !== item.crc) throw new Error(`${item.name} does not match its checksum; the zip is damaged.`)
  } finally { await file.close() }
}

/** Checks every entry's checksum without writing anything. */
export async function verifyZip(path: string): Promise<number> {
  const items = await readZip(path)
  for (const item of items) await copyEntry(path, item, () => {})
  return items.length
}

/**
 * Unpacks the entries `pick` maps to a target path (or skips, with null). Every target must be inside
 * `root`; a damaged entry stops the restore with an error.
 */
export async function unzipTo(path: string, root: string, pick: (name: string) => string | null): Promise<number> {
  let n = 0
  for (const item of await readZip(path)) {
    if (item.name.endsWith('/')) continue
    if (!safeEntryName(item.name)) throw new Error(`The zip holds an unsafe path: ${item.name}`)
    const target = pick(item.name)
    if (!target) continue
    const inside = relative(resolve(root), resolve(target))
    if (!inside || inside.startsWith('..') || isAbsolute(inside)) throw new Error(`The zip would write outside its folder: ${item.name}`)
    await mkdir(dirname(target), { recursive: true })
    const out = await open(target, 'w')
    try { await copyEntry(path, item, async (chunk) => { await out.write(chunk) }) } finally { await out.close() }
    n++
  }
  return n
}

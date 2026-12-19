import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';

export const EXPORT_ZIP_FILENAME = 'shortlinku-appeal-recovery-v6-export.zip';

const EXCLUDED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  'data',
  'uploads',
  '.aistudio',
  '__pycache__',
  '.vercel',
  '.next',
]);

const EXCLUDED_EXTS = new Set(['.zip', '.log', '.pem', '.key']);
const ALREADY_COMPRESSED_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.ico',
  '.woff',
  '.woff2',
  '.mp4',
  '.webm',
  '.gz',
  '.br',
]);
const ALLOWED_ENV_FILES = new Set(['.env.example']);

// Precomputed CRC-32 table (IEEE 802.3 polynomial 0xEDB88320)
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosDateTime(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return { dosTime, dosDate };
}

function shouldSkipDir(name: string): boolean {
  return EXCLUDED_DIRS.has(name) || name.startsWith('.aistudio');
}

function shouldSkipFile(name: string): boolean {
  if (ALLOWED_ENV_FILES.has(name)) return false;
  if (name === '.env' || (name.startsWith('.env.') && !ALLOWED_ENV_FILES.has(name))) {
    return true;
  }
  const ext = path.extname(name).toLowerCase();
  return EXCLUDED_EXTS.has(ext);
}

interface ScannedFile {
  absPath: string;
  relPosix: string;
  size: number;
  mtimeMs: number;
  mtime: Date;
}

async function scanWorkspaceFiles(rootDir: string): Promise<{
  files: ScannedFile[];
  maxMtimeMs: number;
}> {
  const rootReal = await fs.promises.realpath(rootDir);
  const rootPrefix = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
  const files: ScannedFile[] = [];
  let maxMtimeMs = 0;

  const walk = async (dir: string) => {
    const entries = await fs.promises.readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.resolve(dir, entry.name);
      if (!fullPath.startsWith(rootPrefix)) continue;

      if (entry.isDirectory()) {
        if (shouldSkipDir(entry.name)) continue;
        await walk(fullPath);
        continue;
      }

      if (!entry.isFile()) continue;
      if (shouldSkipFile(entry.name)) continue;

      const stat = await fs.promises.lstat(fullPath);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;

      const relPosix = path.relative(rootReal, fullPath).split(path.sep).join('/');
      if (!relPosix || relPosix.startsWith('..')) continue;

      if (stat.mtimeMs > maxMtimeMs) maxMtimeMs = stat.mtimeMs;
      files.push({
        absPath: fullPath,
        relPosix,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
        mtime: stat.mtime,
      });
    }
  };

  await walk(rootReal);
  files.sort((a, b) => (a.relPosix < b.relPosix ? -1 : a.relPosix > b.relPosix ? 1 : 0));
  return { files, maxMtimeMs };
}

function writeBuffer(stream: fs.WriteStream, buf: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      stream.off('drain', onDrain);
      reject(err);
    };
    const onDrain = () => {
      if (settled) return;
      settled = true;
      stream.off('error', onError);
      resolve();
    };
    const ok = stream.write(buf, (err) => {
      if (err) onError(err);
    });
    if (ok) {
      settled = true;
      resolve();
    } else {
      stream.once('drain', onDrain);
      stream.once('error', onError);
    }
  });
}

function closeStream(stream: fs.WriteStream): Promise<void> {
  return new Promise((resolve, reject) => {
    const onFinish = () => {
      stream.off('error', onError);
      resolve();
    };
    const onError = (err: Error) => {
      stream.off('finish', onFinish);
      reject(err);
    };
    stream.once('finish', onFinish);
    stream.once('error', onError);
    stream.end();
  });
}

export interface ExportZipResult {
  zipPath: string;
  filename: string;
  fileCount: number;
  sizeBytes: number;
  reusedCache: boolean;
}

const CACHE_DIR = path.join(os.tmpdir(), 'shortlinku-export-cache');
const CACHE_ZIP_PATH = path.join(CACHE_DIR, EXPORT_ZIP_FILENAME);

let cachedSignature: string | null = null;
let cachedFileCount = 0;
let cachedSizeBytes = 0;
let inFlightBuild: Promise<ExportZipResult> | null = null;

async function buildZipArchive(
  files: ScannedFile[],
  signature: string
): Promise<ExportZipResult> {
  if (files.length > 65535) {
    throw new Error('Jumlah file melebihi batas format ZIP standar.');
  }
  await fs.promises.mkdir(CACHE_DIR, { recursive: true });
  const tmpPath = `${CACHE_ZIP_PATH}.${process.pid}.${Date.now()}.tmp`;
  const out = fs.createWriteStream(tmpPath);

  const centralHeaders: Buffer[] = [];
  let offset = 0;

  try {
    for (const file of files) {
      const raw = await fs.promises.readFile(file.absPath);
      const nameBuf = Buffer.from(file.relPosix, 'utf8');
      const crc = crc32(raw);
      const { dosTime, dosDate } = toDosDateTime(file.mtime);
      const ext = path.extname(file.relPosix).toLowerCase();

      let method = 0; // STORE
      let payload = raw;
      if (!ALREADY_COMPRESSED_EXTS.has(ext) && raw.length > 0) {
        const deflated = zlib.deflateRawSync(raw, { level: 6 });
        if (deflated.length < raw.length) {
          method = 8; // DEFLATE
          payload = deflated;
        }
      }

      // Local File Header (30 bytes + filename)
      const localHeader = Buffer.alloc(30);
      localHeader.writeUInt32LE(0x04034b50, 0); // signature
      localHeader.writeUInt16LE(20, 4); // version needed (2.0)
      localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
      localHeader.writeUInt16LE(method, 8);
      localHeader.writeUInt16LE(dosTime, 10);
      localHeader.writeUInt16LE(dosDate, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(payload.length, 18);
      localHeader.writeUInt32LE(raw.length, 22);
      localHeader.writeUInt16LE(nameBuf.length, 26);
      localHeader.writeUInt16LE(0, 28); // extra len

      await writeBuffer(out, localHeader);
      await writeBuffer(out, nameBuf);
      await writeBuffer(out, payload);

      // Central Directory Header (46 bytes + filename)
      const centralHeader = Buffer.alloc(46);
      centralHeader.writeUInt32LE(0x02014b50, 0); // signature
      centralHeader.writeUInt16LE(20, 4); // version made by
      centralHeader.writeUInt16LE(20, 6); // version needed
      centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 filename flag
      centralHeader.writeUInt16LE(method, 10);
      centralHeader.writeUInt16LE(dosTime, 12);
      centralHeader.writeUInt16LE(dosDate, 14);
      centralHeader.writeUInt32LE(crc, 16);
      centralHeader.writeUInt32LE(payload.length, 20);
      centralHeader.writeUInt32LE(raw.length, 24);
      centralHeader.writeUInt16LE(nameBuf.length, 28);
      centralHeader.writeUInt16LE(0, 30); // extra len
      centralHeader.writeUInt16LE(0, 32); // comment len
      centralHeader.writeUInt16LE(0, 34); // disk start
      centralHeader.writeUInt16LE(0, 36); // internal attrs
      centralHeader.writeUInt32LE(0x81a40000, 38); // external attrs (regular file 0644)
      centralHeader.writeUInt32LE(offset, 42); // relative offset of local header

      centralHeaders.push(centralHeader, nameBuf);
      offset += localHeader.length + nameBuf.length + payload.length;
    }

    const centralDirOffset = offset;
    let centralDirSize = 0;
    for (const part of centralHeaders) {
      await writeBuffer(out, part);
      centralDirSize += part.length;
    }

    // End of Central Directory Record (22 bytes)
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4); // disk number
    eocd.writeUInt16LE(0, 6); // cd start disk
    eocd.writeUInt16LE(files.length, 8); // entries this disk
    eocd.writeUInt16LE(files.length, 10); // total entries
    eocd.writeUInt32LE(centralDirSize, 12);
    eocd.writeUInt32LE(centralDirOffset, 16);
    eocd.writeUInt16LE(0, 20); // comment len
    await writeBuffer(out, eocd);

    await closeStream(out);
    await fs.promises.rename(tmpPath, CACHE_ZIP_PATH);

    const finalStat = await fs.promises.stat(CACHE_ZIP_PATH);
    cachedSignature = signature;
    cachedFileCount = files.length;
    cachedSizeBytes = finalStat.size;

    return {
      zipPath: CACHE_ZIP_PATH,
      filename: EXPORT_ZIP_FILENAME,
      fileCount: files.length,
      sizeBytes: finalStat.size,
      reusedCache: false,
    };
  } catch (err) {
    out.destroy();
    await fs.promises.unlink(tmpPath).catch(() => {});
    throw err;
  }
}

/**
 * Ensures a valid, clean, secret-free export ZIP exists in os.tmpdir().
 * Automatically rebuilds whenever missing or when any project file changes.
 * Concurrent calls share a single in-flight build.
 */
export async function ensureCleanExportZip(
  rootDir: string = process.cwd()
): Promise<ExportZipResult> {
  if (inFlightBuild) {
    return inFlightBuild;
  }

  const run = (async (): Promise<ExportZipResult> => {
    const { files, maxMtimeMs } = await scanWorkspaceFiles(rootDir);
    const totalBytes = files.reduce((sum, f) => sum + f.size, 0);
    const signature = `${files.length}:${Math.floor(maxMtimeMs)}:${totalBytes}`;

    if (cachedSignature === signature) {
      try {
        const st = await fs.promises.stat(CACHE_ZIP_PATH);
        if (st.isFile() && st.size > 0) {
          return {
            zipPath: CACHE_ZIP_PATH,
            filename: EXPORT_ZIP_FILENAME,
            fileCount: cachedFileCount,
            sizeBytes: cachedSizeBytes || st.size,
            reusedCache: true,
          };
        }
      } catch {
        // Cache file missing on disk -> rebuild below
      }
    }

    return buildZipArchive(files, signature);
  })();

  inFlightBuild = run;
  try {
    return await run;
  } finally {
    if (inFlightBuild === run) {
      inFlightBuild = null;
    }
  }
}

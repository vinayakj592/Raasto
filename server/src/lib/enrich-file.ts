import fsp from 'node:fs/promises';

/** First few lines of a text file, captured once at upload so the card
 *  can show real content instead of a generic icon. */
export async function textSnippet(filePath: string): Promise<string | null> {
  let fh: fsp.FileHandle | null = null;
  try {
    fh = await fsp.open(filePath, 'r');
    const buf = Buffer.alloc(4096);
    const { bytesRead } = await fh.read(buf, 0, buf.length, 0);
    if (bytesRead === 0) return null;
    let text = buf.subarray(0, bytesRead).toString('utf8');
    // drop a trailing half-character from the cut, and control noise
    text = text.replace(/�+$/, '').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '');
    const snippet = text.slice(0, 240).trimEnd();
    return snippet.length > 0 ? snippet : null;
  } catch {
    return null;
  } finally {
    await fh?.close();
  }
}

const EOCD_SIG = 0x06054b50;

/** Entry count from a ZIP's end-of-central-directory record — a tail read,
 *  no decompression, no dependencies. Null when it can't be trusted. */
export async function zipEntryCount(filePath: string): Promise<number | null> {
  let fh: fsp.FileHandle | null = null;
  try {
    fh = await fsp.open(filePath, 'r');
    const { size } = await fh.stat();
    if (size < 22) return null;
    // EOCD sits in the last 22..(22+65535) bytes depending on comment length
    const span = Math.min(size, 22 + 65_535);
    const buf = Buffer.alloc(span);
    await fh.read(buf, 0, span, size - span);
    for (let i = buf.length - 22; i >= 0; i--) {
      if (buf.readUInt32LE(i) === EOCD_SIG) {
        const total = buf.readUInt16LE(i + 10);
        // 0xFFFF means ZIP64 — the real count lives elsewhere; skip it
        return total === 0xffff ? null : total;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    await fh?.close();
  }
}

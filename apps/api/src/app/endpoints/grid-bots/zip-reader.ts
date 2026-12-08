import { inflateRawSync } from 'node:zlib';

export interface ZipEntry {
  content: Buffer;
  name: string;
}

const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;

/**
 * Minimal ZIP reader for Pionex export archives. Supports the entry
 * layouts Pionex produces (stored and deflated entries, no encryption,
 * no ZIP64) without adding a dependency for a single call site.
 */
export function extractZipEntries(buffer: Buffer): ZipEntry[] {
  const endOfCentralDirectory = findEndOfCentralDirectory(buffer);

  if (endOfCentralDirectory < 0) {
    throw new Error('Not a ZIP archive: end of central directory not found');
  }

  const entryCount = buffer.readUInt16LE(endOfCentralDirectory + 10);
  let offset = buffer.readUInt32LE(endOfCentralDirectory + 16);
  const entries: ZipEntry[] = [];

  for (let i = 0; i < entryCount; i++) {
    if (buffer.readUInt32LE(offset) !== CENTRAL_DIRECTORY_SIGNATURE) {
      throw new Error('Not a ZIP archive: corrupt central directory');
    }

    const generalPurposeFlags = buffer.readUInt16LE(offset + 8);
    const compressionMethod = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const fileNameLength = buffer.readUInt16LE(offset + 28);
    const extraFieldLength = buffer.readUInt16LE(offset + 30);
    const fileCommentLength = buffer.readUInt16LE(offset + 32);
    const localHeaderOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer
      .subarray(offset + 46, offset + 46 + fileNameLength)
      .toString('utf8');

    offset += 46 + fileNameLength + extraFieldLength + fileCommentLength;

    if (name.endsWith('/')) {
      continue;
    }

    if (generalPurposeFlags & 0x1) {
      throw new Error(`Encrypted ZIP entries are not supported (${name})`);
    }

    if (
      buffer.readUInt32LE(localHeaderOffset) !== LOCAL_FILE_HEADER_SIGNATURE
    ) {
      throw new Error('Not a ZIP archive: corrupt local file header');
    }

    const localFileNameLength = buffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraFieldLength = buffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart =
      localHeaderOffset + 30 + localFileNameLength + localExtraFieldLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      entries.push({ content: Buffer.from(compressed), name });
    } else if (compressionMethod === 8) {
      entries.push({ content: inflateRawSync(compressed), name });
    } else {
      throw new Error(
        `Unsupported ZIP compression method ${compressionMethod} (${name})`
      );
    }
  }

  return entries;
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  // The end-of-central-directory record is at least 22 bytes and can be
  // followed by a comment of up to 65535 bytes
  const start = Math.max(0, buffer.length - 22 - 65_535);

  for (let i = buffer.length - 22; i >= start; i--) {
    if (buffer.readUInt32LE(i) === END_OF_CENTRAL_DIRECTORY_SIGNATURE) {
      return i;
    }
  }

  return -1;
}

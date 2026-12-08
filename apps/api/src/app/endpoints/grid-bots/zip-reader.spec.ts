import { crc32, deflateRawSync } from 'node:zlib';

import { extractZipEntries } from './zip-reader';

/**
 * Builds a minimal ZIP archive in memory (stored or raw-deflated
 * entries) so the reader can be tested without binary fixtures.
 */
function buildZip({
  entries
}: {
  entries: { content: string; method: 0 | 8; name: string }[];
}): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const { content, method, name } of entries) {
    const raw = Buffer.from(content, 'utf8');
    const compressed = method === 8 ? deflateRawSync(raw) : raw;
    const nameBuffer = Buffer.from(name, 'utf8');
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuffer.length, 26);

    localParts.push(localHeader, nameBuffer, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuffer.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuffer);

    offset += localHeader.length + nameBuffer.length + compressed.length;
  }

  const centralDirectory = Buffer.concat(centralParts);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralDirectory.length, 12);
  end.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, centralDirectory, end]);
}

describe('extractZipEntries', () => {
  it('extracts stored entries', () => {
    const zip = buildZip({
      entries: [{ content: 'a,b,c', method: 0, name: 'trading.csv' }]
    });

    const entries = extractZipEntries(zip);

    expect(entries).toHaveLength(1);
    expect(entries[0].name).toBe('trading.csv');
    expect(entries[0].content.toString('utf8')).toBe('a,b,c');
  });

  it('extracts deflated entries in subdirectories', () => {
    const zip = buildZip({
      entries: [
        {
          content: 'x'.repeat(5000),
          method: 8,
          name: 'export/raw-trading-details.csv'
        },
        { content: 'note', method: 0, name: 'readme.txt' }
      ]
    });

    const entries = extractZipEntries(zip);

    expect(entries.map(({ name }) => name)).toEqual([
      'export/raw-trading-details.csv',
      'readme.txt'
    ]);
    expect(entries[0].content.toString('utf8')).toBe('x'.repeat(5000));
  });

  it('rejects a buffer that is not a ZIP archive', () => {
    expect(() => {
      extractZipEntries(Buffer.from('this is not a zip'));
    }).toThrow('Not a ZIP archive');
  });
});

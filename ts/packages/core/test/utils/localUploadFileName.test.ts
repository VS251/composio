import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as os from 'node:os';
import * as path from 'node:path';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import ComposioClient from '@composio/client';

import { getFileDataAfterUploadingToS3 } from '../../src/utils/fileUtils.node';

// The S3 PUT goes through the SSRF guard, which resolves the presigned host.
vi.mock('node:dns/promises', () => ({
  lookup: vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]),
}));

vi.mock('../../src/utils/uuid', () => ({
  getRandomShortId: vi.fn(() => 'abc12345'),
  getRandomUUID: vi.fn(() => '12345678-1234-1234-1234-123456789012'),
}));

/**
 * Issue #5052: the upload name for a local file took its "extension" from the
 * whole path, so an extensionless file or a dot in a directory name put local
 * directory names into the descriptor sent to the tool. Without an extension the
 * name falls back to the MIME type's, as URL uploads already do
 * (`application/octet-stream` gives `octet-stream`).
 */
describe('upload name for a local file', () => {
  let root: string;
  let createPresignedURL: ReturnType<typeof vi.fn>;
  let client: ComposioClient;

  const upload = (relativePath: string) => {
    const filePath = path.join(root, relativePath);
    mkdirSync(path.dirname(filePath), { recursive: true });
    writeFileSync(filePath, 'contents');
    return getFileDataAfterUploadingToS3(filePath, {
      toolSlug: 'test-tool',
      toolkitSlug: 'test-toolkit',
      client,
    });
  };

  beforeEach(() => {
    root = mkdtempSync(path.join(os.tmpdir(), 'composio-upload-name-'));
    createPresignedURL = vi.fn().mockResolvedValue({
      key: 'test-key',
      type: 'new',
      new_presigned_url: 'https://s3.example.com/upload',
    });
    client = { files: { createPresignedURL } } as unknown as ComposioClient;
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));
    vi.spyOn(Date, 'now').mockReturnValue(1640995200000);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it('keeps the extension of an ordinary file', async () => {
    const result = await upload('reports/q3.pdf');
    expect(result.name).toBe('file_ts1640995200000abc12345.pdf');
  });

  it('does not put the path of an extensionless file into the name', async () => {
    const result = await upload('proj/LICENSE');
    expect(result.name).toBe('file_ts1640995200000abc12345.octet-stream');
    expect(result.name).not.toContain(root);
  });

  it('ignores a dot in a directory name', async () => {
    const result = await upload('my.project/Makefile');
    expect(result.name).toBe('file_ts1640995200000abc12345.octet-stream');
  });

  it('takes the extension from the file name when a directory also has a dot', async () => {
    const result = await upload('my.project/notes.txt');
    expect(result.name).toBe('file_ts1640995200000abc12345.txt');
  });

  it('does not read a leading dot as an extension', async () => {
    const result = await upload('proj/.prettierrc');
    expect(result.name).toBe('file_ts1640995200000abc12345.octet-stream');
  });

  it('sends the same name to the presigned URL request', async () => {
    const result = await upload('my.project/Makefile');
    expect(createPresignedURL.mock.calls[0][0]).toMatchObject({ filename: result.name });
  });
});

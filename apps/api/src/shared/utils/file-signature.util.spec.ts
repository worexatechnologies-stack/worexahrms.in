import { detectVerifiedMime, sanitizeDownloadFilename } from './file-signature.util';

const DOC_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/webp']);
const IMG_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

describe('file-signature.util', () => {
  it('accepts valid PNG, JPEG, WEBP, GIF, and PDF magic headers', () => {
    expect(
      detectVerifiedMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), DOC_MIMES),
    ).toBe('image/png');
    expect(
      detectVerifiedMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00]), DOC_MIMES),
    ).toBe('image/jpeg');
    expect(
      detectVerifiedMime(Buffer.from('RIFF1234WEBPextra'), DOC_MIMES),
    ).toBe('image/webp');
    expect(
      detectVerifiedMime(Buffer.from('GIF89a...'), IMG_MIMES),
    ).toBe('image/gif');
    expect(
      detectVerifiedMime(Buffer.from('%PDF-1.7\n...'), DOC_MIMES),
    ).toBe('application/pdf');
  });

  it('rejects HTML, SVG, scripts, or spoofed payloads even if claimed as image/pdf', () => {
    expect(detectVerifiedMime(Buffer.from('<script>alert(1)</script>'), DOC_MIMES)).toBeNull();
    expect(detectVerifiedMime(Buffer.from('<svg onload=alert(1)>'), DOC_MIMES)).toBeNull();
    expect(detectVerifiedMime(Buffer.from('<html><body>XSS</body></html>'), IMG_MIMES)).toBeNull();
    expect(detectVerifiedMime(Buffer.from('%PDF-1.7\n...'), IMG_MIMES)).toBeNull();
  });

  it('sanitizes filenames against path traversal and header injection', () => {
    expect(sanitizeDownloadFilename('../../etc/passwd"\r\nX-Inject: true')).toBe(
      'passwd___X-Inject_ true',
    );
    expect(sanitizeDownloadFilename('')).toBe('document');
  });
});

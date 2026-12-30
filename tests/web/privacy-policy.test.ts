import { describe, expect, it } from 'vitest';
import { privacySections } from '../../src/web/privacy/policy';

const textOf = (email: string) =>
  privacySections({ email })
    .flatMap((s) => [s.title, s.intro ?? '', ...s.items])
    .join('\n');

describe('개인정보 처리방침 [S69]', () => {
  it('문의 이메일이 정해지기 전에는 요청할 곳이 있는 것처럼 쓰지 않는다', () => {
    expect(textOf('')).toContain('문의받을 이메일을 준비하고 있어요');
    expect(textOf('')).not.toContain('요청하시면');
  });

  it('문의 이메일이 있으면 삭제를 요청할 곳으로 안내한다', () => {
    expect(textOf('help@example.com')).toContain('문의 이메일(help@example.com)로 요청하시면');
  });

  it('정보가 거치는 회사를 모두 적는다', () => {
    for (const name of ['카카오', 'Cloudflare', 'Google Fonts']) {
      expect(textOf('')).toContain(name);
    }
  });
});

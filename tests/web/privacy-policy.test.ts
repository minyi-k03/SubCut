import { describe, expect, it } from 'vitest';
import { privacySections } from '../../src/web/privacy/policy';

const EMPTY = { name: '', email: '' };
const FILLED = { name: '홍길동', email: 'help@example.com' };

const textOf = (operator: { name: string; email: string }) =>
  privacySections(operator)
    .flatMap((s) => [s.title, s.intro ?? '', ...s.items])
    .join('\n');

describe('개인정보 처리방침 [S69]', () => {
  it('문의 이메일이 정해지기 전에는 요청할 곳이 있는 것처럼 쓰지 않는다', () => {
    expect(textOf(EMPTY)).toContain('문의받을 이메일을 준비하고 있어요');
    expect(textOf(EMPTY)).not.toContain('요청하시면');
  });

  it('문의 이메일이 있으면 삭제를 요청할 곳으로 안내한다', () => {
    expect(textOf(FILLED)).toContain(
      '문의 이메일(help@example.com)로 요청하시면 본인인지 확인하고 10일 안에',
    );
  });

  it('운영자 정보가 있으면 보호책임자 이름과 연락처를 적고, 없으면 준비 중이라고 적는다', () => {
    expect(textOf(FILLED)).toContain('홍길동 (help@example.com)');
    expect(textOf(EMPTY)).toContain('책임자 이름과 연락처를 준비하고 있어요');
  });

  it('정보가 거치는 회사를 모두 적는다', () => {
    for (const name of ['카카오', 'Cloudflare', 'Google Fonts']) {
      expect(textOf(EMPTY)).toContain(name);
    }
  });

  it('해지 이유와 제휴 체험 기록을 추천과 통계에 쓴다고 적는다', () => {
    expect(textOf(EMPTY)).toMatch(/해지 이유.*대안 서비스.*통계/);
    expect(textOf(EMPTY)).toMatch(/제휴 체험을 보거나 누른 기록.*추천.*통계/);
  });

  // 개인정보 보호법 제22조 제3항, 제28조의8 제2항, 제30조 제1항, 시행령 제31조 제1항
  it('법에서 정한 항목의 제목을 빠뜨리지 않는다', () => {
    const titles = privacySections(EMPTY).map((s) => s.title);
    for (const title of [
      '받는 정보와 쓰는 이유',
      '정보를 쓰는 근거',
      '보관 기간',
      '지우는 방법',
      '일을 맡긴 회사와 정보가 거치는 곳',
      '해외로 옮겨지는 정보',
      '쿠키와 접속 기록',
      '정보를 지키는 방법',
      '내 정보에 대한 권리',
      '개인정보 보호책임자',
    ]) {
      expect(titles).toContain(title);
    }
  });
});

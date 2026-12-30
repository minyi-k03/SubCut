import { useEffect } from 'react';
import { OPERATOR } from '../app/operator';
import { PRIVACY_UPDATED_AT, privacySections } from './policy';
import styles from './PrivacyPage.module.css';

/** 개인정보 처리방침. 로그인 없이 누구나 볼 수 있다 */
export function PrivacyPage() {
  // 맨 아래 링크로 들어오므로, 이전 화면의 스크롤 위치에서 시작하지 않게 한다
  useEffect(() => window.scrollTo(0, 0), []);

  return (
    <article className={styles.page}>
      <header>
        <h1 className={styles.heading}>개인정보 처리방침</h1>
        <p className={styles.updated}>
          구독컷이 어떤 정보를 왜 받고 언제 지우는지 적었어요. 마지막 수정 {PRIVACY_UPDATED_AT}
        </p>
      </header>
      {privacySections(OPERATOR).map((section) => (
        <section key={section.title} className={styles.section}>
          <h2 className={styles.title}>{section.title}</h2>
          {section.intro ? <p>{section.intro}</p> : null}
          <ul className={styles.list}>
            {section.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
      {OPERATOR.name ? <p className={styles.updated}>개인정보 담당 {OPERATOR.name}</p> : null}
    </article>
  );
}

import { Link } from 'react-router';
import styles from './Footer.module.css';
import { OPERATOR } from './operator';

/** 화면 맨 아래 운영자 정보와 개인정보 처리방침 링크 (카카오 비즈니스 정보 심사에 필요, 2026-12-30 승인) */
export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <p className={styles.name}>구독컷</p>
        {OPERATOR.name ? <p>운영자 {OPERATOR.name}</p> : null}
        {OPERATOR.email ? (
          <a className={styles.link} href={`mailto:${OPERATOR.email}`}>
            문의 {OPERATOR.email}
          </a>
        ) : null}
        <Link className={styles.link} to="/privacy">
          개인정보 처리방침
        </Link>
      </div>
    </footer>
  );
}

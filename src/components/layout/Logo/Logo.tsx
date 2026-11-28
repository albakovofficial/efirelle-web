import Link from "next/link";
import styles from "./Logo.module.css";

/** Логотип Efirelle (с большой буквы): двойная «ll» — индикатор громкости, над низкой полоской — красная точка эфира, как на иконке. */
export function Logo() {
  return (
    <Link href="/" className={styles.logo} aria-label="Efirelle — на главную">
      <span className={styles.word} aria-hidden="true">
        Efire
        <span className={`${styles.bar} ${styles.barTall}`} />
        <span className={`${styles.bar} ${styles.barShort}`} />e
      </span>
    </Link>
  );
}

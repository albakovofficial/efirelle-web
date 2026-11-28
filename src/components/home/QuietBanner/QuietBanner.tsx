import Link from "next/link";
import { useId, type ReactNode } from "react";
import styles from "./QuietBanner.module.css";

interface QuietBannerProps {
  title?: string;
  subtitle?: string;
  /** Кнопки справа: «Начать эфир», «Войти» и т. п. */
  actions?: { label: string; href: string; primary?: boolean }[];
  children?: ReactNode;
}

/** Спокойная карточка, когда смотреть нечего: знак иконки — «дышащие» полоски и красная точка эфира. */
export function QuietBanner({
  title = "Эфиров сейчас нет",
  subtitle = "Пришлём уведомление, когда ваши каналы начнут трансляцию",
  actions = [],
}: QuietBannerProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.banner}>
      <span className={styles.mark} aria-hidden="true">
        <span className={`${styles.bar} ${styles.tall}`} />
        <span className={`${styles.bar} ${styles.short}`} />
        <span className={styles.dot} />
      </span>
      <span className={styles.text}>
        <h2 id={id} className={styles.title}>{title}</h2>
        <p className={styles.subtitle}>{subtitle}</p>
      </span>
      {actions.length > 0 && (
        <span className={styles.actions}>
          {actions.map((action) => (
            <Link key={action.href} href={action.href} className={action.primary ? styles.primary : styles.secondary}>
              {action.label}
            </Link>
          ))}
        </span>
      )}
    </section>
  );
}

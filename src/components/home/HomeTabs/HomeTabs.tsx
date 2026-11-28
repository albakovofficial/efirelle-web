import Link from "next/link";
import styles from "./HomeTabs.module.css";

export type HomeTab = "following" | "recommended";

const TABS: { id: HomeTab; label: string }[] = [
  { id: "following", label: "Отслеживаемые" },
  { id: "recommended", label: "Рекомендации" },
];

/** Переключатель главной: «Отслеживаемые · Рекомендации», как в приложении. Ссылки — вкладку можно открыть и переслать. */
export function HomeTabs({ active }: { active: HomeTab }) {
  return (
    <nav className={styles.tabs} aria-label="Разделы главной">
      {TABS.map((tab) => (
        <Link
          key={tab.id}
          href={`/?tab=${tab.id}`}
          className={`${styles.tab} ${tab.id === active ? styles.active : ""}`}
          aria-current={tab.id === active ? "page" : undefined}
          scroll={false}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

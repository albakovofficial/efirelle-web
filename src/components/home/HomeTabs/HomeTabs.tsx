import Link from "next/link";
import styles from "./HomeTabs.module.css";

export type HomeTab = "following" | "live" | "clips";

const TABS: { id: HomeTab; label: string }[] = [
  { id: "following", label: "Отслеживаемое" },
  { id: "live", label: "В эфире" },
  { id: "clips", label: "Клипы" },
];

/** Вкладки главной таблетками: выбранная — синяя. Ссылки, чтобы вкладку можно было открыть и переслать. */
export function HomeTabs({ active }: { active: HomeTab }) {
  return (
    <nav className={styles.tabs} aria-label="Разделы главной">
      {TABS.map((tab) => (
        <Link
          key={tab.id}
          href={tab.id === "following" ? "/" : `/?tab=${tab.id}`}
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

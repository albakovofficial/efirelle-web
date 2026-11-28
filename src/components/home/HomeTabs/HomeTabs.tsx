"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import styles from "./HomeTabs.module.css";

export type HomeTab = "following" | "recommended";

const TABS: { id: HomeTab; label: string }[] = [
  { id: "following", label: "Отслеживаемые" },
  { id: "recommended", label: "Рекомендации" },
];

/**
 * Переключатель главной «Отслеживаемые · Рекомендации», как в приложении.
 * Синяя подложка плавно переезжает сразу по нажатию, не дожидаясь новой вкладки с сервера.
 * Это ссылки: вкладку можно открыть в новом окне и переслать.
 */
export function HomeTabs({ active }: { active: HomeTab }) {
  const router = useRouter();
  const [selected, setSelected] = useState(active);
  const [, startTransition] = useTransition();
  useEffect(() => setSelected(active), [active]);
  const index = TABS.findIndex((tab) => tab.id === selected);

  return (
    <nav className={styles.tabs} aria-label="Разделы главной">
      <span className={styles.indicator} style={{ transform: `translateX(${index * 100}%)` }} aria-hidden="true" />
      {TABS.map((tab) => {
        const href = `/?tab=${tab.id}`;
        return (
          <Link
            key={tab.id}
            href={href}
            className={`${styles.tab} ${tab.id === selected ? styles.active : ""}`}
            aria-current={tab.id === active ? "page" : undefined}
            scroll={false}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
              event.preventDefault();
              if (tab.id === selected) return;
              setSelected(tab.id);
              startTransition(() => router.push(href, { scroll: false }));
            }}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

import { Icon } from "@/components/ui/Icon/Icon";
import styles from "./RoleIcon.module.css";

/** Значок роли перед ником: автор эфира — красные «волны эфира», модератор — изумрудный щит. */
export function RoleIcon({ role }: { role: "broadcaster" | "moderator" }) {
  const isAuthor = role === "broadcaster";
  return (
    <span className={`${styles.icon} ${isAuthor ? styles.author : styles.moderator}`}>
      <Icon name={isAuthor ? "waves" : "shield"} size={12} label={isAuthor ? "Автор эфира" : "Модератор"} />
    </span>
  );
}

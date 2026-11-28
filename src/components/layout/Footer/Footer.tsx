import Link from "next/link";
import { Logo } from "@/components/layout/Logo/Logo";
import { contacts } from "@/config/contacts";
import styles from "./Footer.module.css";

const links = [
  { href: "/rules", label: "Правила сообщества" },
  { href: "/privacy", label: "Конфиденциальность" },
  { href: "/support", label: "Поддержка" },
];

/** Подвал сайта карточкой: логотип с подписью, правовые страницы и контакты. Всегда прижат к низу экрана. */
export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.card}>
        <div className={styles.brand}>
          <Logo />
          <p className={styles.tagline}>Живые трансляции — с компьютера и iPhone</p>
        </div>
        <div className={styles.line} />
        <div className={styles.bottom}>
          <nav aria-label="Информация" className={styles.links}>
            {links.map((link) => (
              <Link key={link.href} href={link.href} className={styles.link}>
                {link.label}
              </Link>
            ))}
          </nav>
          <p className={styles.meta}>
            © {new Date().getFullYear()} Efirelle ·{" "}
            <a href={`mailto:${contacts.info}`} className={styles.link}>
              {contacts.info}
            </a>
          </p>
        </div>
      </div>
    </footer>
  );
}

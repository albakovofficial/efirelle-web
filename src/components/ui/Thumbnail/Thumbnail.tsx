import type { ReactNode } from "react";
import { toneStyle } from "@/theme/tones";
import type { Tone } from "@/types";
import styles from "./Thumbnail.module.css";

interface ThumbnailProps {
  tone: Tone;
  /** Пропорция: превью эфира 16/9, обложка категории 3/4. */
  ratio?: "16/9" | "3/4" | "free";
  radius?: "md" | "lg" | "xl";
  className?: string;
  /** Кадр эфира; пока его нет или он не загрузился — видна обложка цвета категории. */
  image?: string | null;
  /** Метки поверх превью (бейджи, кнопки плеера). */
  children?: ReactNode;
}

/**
 * Превью: настоящий кадр эфира поверх обложки в пастельном тоне. Пока кадра нет —
 * мягкая композиция из кругов цвета категории.
 */
export function Thumbnail({ tone, ratio = "16/9", radius = "lg", className, image, children }: ThumbnailProps) {
  const classes = [styles.thumb, styles[`ratio-${ratio.replace("/", "-")}`], styles[`radius-${radius}`], className]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={classes} style={toneStyle(tone)}>
      <span className={styles.orbLarge} aria-hidden="true" />
      <span className={styles.orbSmall} aria-hidden="true" />
      {/* Кадр обновляется раз в минуту, адрес меняется вместе с ним — оптимизатор Next.js тут не нужен. */}
      {image && <img className={styles.image} src={image} alt="" loading="lazy" decoding="async" />}
      {children}
    </span>
  );
}

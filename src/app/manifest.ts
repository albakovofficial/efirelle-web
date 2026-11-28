import type { MetadataRoute } from "next";

/** Установка сайта на экран «Домой» (Android, ПК): название и иконка — та же, что у приложения. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Efirelle — живые трансляции",
    short_name: "Efirelle",
    start_url: "/",
    display: "standalone",
    background_color: "#F6F5F9",
    theme_color: "#2F5BDE",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}

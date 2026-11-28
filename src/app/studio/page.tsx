import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { StudioDashboard } from "@/components/studio/StudioDashboard/StudioDashboard";
import { WatchRoomProvider } from "@/components/watch/WatchRoom/WatchRoom";
import { getAllCategories, getChannelWatch, getCurrentViewer, getStudio } from "@/data/api";
import { loginHref } from "@/lib/routes";

export const metadata: Metadata = { title: "Управление трансляцией", robots: { index: false } };

/**
 * Студия автора — управление трансляцией: статус и счётчики, свой эфир, вкладки настроек,
 * журнал действий и чат. Комната своего канала даёт зрителей, паузу и чат в реальном времени.
 */
export default async function StudioPage() {
  const [studio, categories, viewer] = await Promise.all([getStudio(), getAllCategories(), getCurrentViewer()]);
  if (!studio || !viewer) redirect(loginHref("/studio"));
  const watch = await getChannelWatch(studio.channel.slug);
  if (!watch) redirect(loginHref("/studio"));

  return (
    <WatchRoomProvider watch={watch} viewer={viewer}>
      <StudioDashboard studio={studio} categories={categories} />
    </WatchRoomProvider>
  );
}

import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppHealthPanel } from "@/components/admin/AppHealthPanel";
import { PushSettings } from "@/components/admin/PushSettings";
import { ReportsQueue } from "@/components/admin/ReportsQueue";
import { TranscodeSettings } from "@/components/admin/TranscodeSettings";
import { FollowingSidebar } from "@/components/layout/FollowingSidebar/FollowingSidebar";
import { PageShell } from "@/components/layout/PageShell/PageShell";
import { PageHeader } from "@/components/ui/PageHeader/PageHeader";
import { getAdminReports, getAppHealth, getFollowingLive, getPushStatus, getTranscode } from "@/data/api";

export const metadata: Metadata = { title: "Администрирование", robots: { index: false } };

/** Администрирование: уведомления на iPhone, качество эфиров, сбои приложения и открытые жалобы. Только для администраторов, остальным — «не найдено». */
export default async function AdminPage() {
  const [reports, push, transcode, following, health] = await Promise.all([
    getAdminReports(),
    getPushStatus(),
    getTranscode(),
    getFollowingLive(),
    getAppHealth(),
  ]);
  if (!reports || !push || transcode === null) notFound();

  return (
    <PageShell sidebar={<FollowingSidebar streams={following} />}>
      <PageHeader title="Администрирование" subtitle={`Жалоб открыто: ${reports.length} — рассматривайте каждую в течение 24 часов`} />
      <PushSettings status={push} />
      <TranscodeSettings enabled={transcode} />
      {health && <AppHealthPanel health={health} />}
      <ReportsQueue reports={reports} />
    </PageShell>
  );
}

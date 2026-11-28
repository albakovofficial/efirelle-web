import Link from "next/link";
import { ClipCard } from "@/components/clips/ClipCard/ClipCard";
import { ContinueWatching } from "@/components/home/ContinueWatching/ContinueWatching";
import { HomeTabs, type HomeTab } from "@/components/home/HomeTabs/HomeTabs";
import { QuietBanner } from "@/components/home/QuietBanner/QuietBanner";
import { FollowingSidebar } from "@/components/layout/FollowingSidebar/FollowingSidebar";
import { PageShell } from "@/components/layout/PageShell/PageShell";
import { ScheduleCard } from "@/components/schedule/ScheduleCard";
import { StreamCard } from "@/components/stream/StreamCard/StreamCard";
import { AutoGrid } from "@/components/ui/AutoGrid/AutoGrid";
import { Section } from "@/components/ui/Section/Section";
import { getCurrentViewer, getHomeFeed, getRecommendedStreams } from "@/data/api";
import { loginHref } from "@/lib/routes";
import type { Clip, HomeFeed, Stream } from "@/types";
import styles from "./page.module.css";

/** Эфиров на странице «Рекомендаций». */
const LIVE_PAGE_SIZE = 24;
/** Сколько рекомендованных эфиров показать блоком во вкладке «Отслеживаемые». */
const SUGGESTED_LIVE = 6;

interface HomeProps {
  searchParams: Promise<{ tab?: string; page?: string }>;
}

/**
 * Главная, как в приложении: «Отслеживаемые · Рекомендации».
 * Отслеживаемые — ваши каналы в эфире, «Продолжить просмотр», «Популярные клипы» и анонсы;
 * Рекомендации — только идущие эфиры. Гость сразу попадает в «Рекомендации».
 */
export default async function HomePage({ searchParams }: HomeProps) {
  const params = await searchParams;
  const [feed, viewer] = await Promise.all([getHomeFeed(), getCurrentViewer()]);
  const tab: HomeTab =
    params.tab === "recommended" || params.tab === "live" ? "recommended" : params.tab === "following" ? "following" : viewer ? "following" : "recommended";
  const following = feed.following.flatMap((status) => (status.stream ? [status.stream] : []));

  return (
    <PageShell sidebar={<FollowingSidebar streams={following} />}>
      <div className={styles.top}>
        <HomeTabs active={tab} />
      </div>
      {/* Новая вкладка мягко проявляется (key — чтобы анимация шла при каждой смене). */}
      <div key={tab} className={styles.content}>
        {tab === "following" ? (
          <FollowingTab feed={feed} live={following} signedIn={viewer !== null} />
        ) : (
          <RecommendedTab page={Math.max(1, Number(params.page) || 1)} signedIn={viewer !== null} />
        )}
      </div>
    </PageShell>
  );
}

function BigStreams({ streams }: { streams: Stream[] }) {
  return (
    <AutoGrid min={380} gap={20} rowGap={32}>
      {streams.map((stream) => (
        <StreamCard key={stream.id} stream={stream} />
      ))}
    </AutoGrid>
  );
}

function PopularClips({ clips }: { clips: Clip[] }) {
  if (clips.length === 0) return null;
  return (
    <Section id="clips" title="Популярные клипы" subtitle="Лучшие 30 секунд эфиров за неделю">
      <AutoGrid min={170} gap={16} rowGap={24}>
        {clips.map((clip) => (
          <ClipCard key={clip.id} clip={clip} tall />
        ))}
      </AutoGrid>
    </Section>
  );
}

async function FollowingTab({ feed, live, signedIn }: { feed: HomeFeed; live: Stream[]; signedIn: boolean }) {
  // Блок «Рекомендуем»: идущие эфиры, кроме тех, что уже показаны выше как ваши.
  const shown = new Set(live.map((stream) => stream.id));
  const suggested = (await getRecommendedStreams(0, SUGGESTED_LIVE + live.length)).streams
    .filter((stream) => !shown.has(stream.id))
    .slice(0, SUGGESTED_LIVE);

  return (
    <>
      {!signedIn ? (
        <QuietBanner
          title="Отслеживайте любимые каналы"
          subtitle="Их эфиры появятся здесь, а уведомление придёт, как только они начнут трансляцию"
          actions={[
            { label: "Войти", href: loginHref("/"), primary: true },
            { label: "Регистрация", href: "/register" },
          ]}
        />
      ) : live.length > 0 ? (
        <BigStreams streams={live} />
      ) : (
        <QuietBanner
          subtitle={
            suggested.length > 0
              ? "Пришлём уведомление, когда ваши каналы начнут трансляцию. А пока — рекомендации ниже"
              : "Пришлём уведомление, когда ваши каналы начнут трансляцию"
          }
          actions={[{ label: "Начать свой эфир", href: "/studio" }]}
        />
      )}

      {suggested.length > 0 && (
        <Section
          id="recommended"
          title="Рекомендуем"
          subtitle="Идут прямо сейчас — подобрали по тому, что вы смотрите"
          action={{ label: "Все рекомендации", href: "/?tab=recommended" }}
        >
          <BigStreams streams={suggested} />
        </Section>
      )}

      {feed.continueWatching.length > 0 && (
        <Section id="continue" title="Продолжить просмотр" subtitle="Записи эфиров с того места, где вы остановились">
          <ContinueWatching items={feed.continueWatching} />
        </Section>
      )}

      <PopularClips clips={feed.clips} />

      {feed.upcoming.length > 0 && (
        <Section id="upcoming" title="Скоро в эфире" subtitle="Анонсы авторов — нажмите «Напомнить», и мы пришлём уведомление">
          <AutoGrid min={240}>
            {feed.upcoming.map((item) => (
              <ScheduleCard key={item.id} item={item} signedIn={signedIn} />
            ))}
          </AutoGrid>
        </Section>
      )}
    </>
  );
}

/** Только идущие эфиры в порядке рекомендаций, страницами. */
async function RecommendedTab({ page, signedIn }: { page: number; signedIn: boolean }) {
  const { streams, total } = await getRecommendedStreams(0, page * LIVE_PAGE_SIZE);
  if (total === 0) {
    return (
      <QuietBanner
        title="Сейчас никто не в эфире"
        subtitle="Загляните чуть позже — или начните свой эфир: с компьютера через OBS или прямо с iPhone"
        actions={[{ label: "Начать свой эфир", href: signedIn ? "/studio" : loginHref("/studio"), primary: true }]}
      />
    );
  }
  return (
    <>
      <BigStreams streams={streams} />
      {streams.length < total && (
        <Link href={`/?tab=recommended&page=${page + 1}`} scroll={false} className="more-link">
          Показать ещё {Math.min(LIVE_PAGE_SIZE, total - streams.length)}
        </Link>
      )}
    </>
  );
}

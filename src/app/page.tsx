import Link from "next/link";
import { ClipCard } from "@/components/clips/ClipCard/ClipCard";
import { ContinueWatching } from "@/components/home/ContinueWatching/ContinueWatching";
import { HomeTabs, type HomeTab } from "@/components/home/HomeTabs/HomeTabs";
import { QuietBanner } from "@/components/home/QuietBanner/QuietBanner";
import { FollowingSidebar } from "@/components/layout/FollowingSidebar/FollowingSidebar";
import { PageShell } from "@/components/layout/PageShell/PageShell";
import { MomentCard } from "@/components/moments/MomentCard/MomentCard";
import { ScheduleCard } from "@/components/schedule/ScheduleCard";
import { StreamCard } from "@/components/stream/StreamCard/StreamCard";
import { AutoGrid } from "@/components/ui/AutoGrid/AutoGrid";
import { Section, SectionEmpty } from "@/components/ui/Section/Section";
import { getCurrentViewer, getHomeFeed, getPopularClips, getRecommendedStreams } from "@/data/api";
import type { HomeFeed, Stream } from "@/types";

/** Эфиров на странице вкладки «В эфире». */
const LIVE_PAGE_SIZE = 24;

interface HomeProps {
  searchParams: Promise<{ tab?: string; page?: string }>;
}

/**
 * Главная: вкладки-таблетки «Отслеживаемое · В эфире · Клипы».
 * Отслеживаемое — ваши каналы в эфире крупными карточками, «Продолжить просмотр», анонсы и моменты.
 */
export default async function HomePage({ searchParams }: HomeProps) {
  const params = await searchParams;
  const tab: HomeTab = params.tab === "live" || params.tab === "clips" ? params.tab : "following";
  const [feed, viewer] = await Promise.all([getHomeFeed(), getCurrentViewer()]);
  const following = feed.following.flatMap((status) => (status.stream ? [status.stream] : []));

  return (
    <PageShell sidebar={<FollowingSidebar streams={following} />}>
      <HomeTabs active={tab} />
      {tab === "following" && <FollowingTab feed={feed} live={following} signedIn={viewer !== null} />}
      {tab === "live" && <LiveTab page={Math.max(1, Number(params.page) || 1)} />}
      {tab === "clips" && <ClipsTab />}
    </PageShell>
  );
}

function BigStreams({ streams }: { streams: Stream[] }) {
  return (
    <AutoGrid min={420}>
      {streams.map((stream) => (
        <StreamCard key={stream.id} stream={stream} />
      ))}
    </AutoGrid>
  );
}

function FollowingTab({ feed, live, signedIn }: { feed: HomeFeed; live: Stream[]; signedIn: boolean }) {
  return (
    <>
      {live.length > 0 ? <BigStreams streams={live} /> : <QuietBanner />}

      {feed.continueWatching.length > 0 && (
        <Section id="continue" title="Продолжить просмотр">
          <ContinueWatching items={feed.continueWatching} />
        </Section>
      )}

      {feed.upcoming.length > 0 && (
        <Section id="upcoming" title="Скоро в эфире" subtitle="Анонсы авторов — нажмите «Напомнить», и мы пришлём уведомление">
          <AutoGrid min={240}>
            {feed.upcoming.map((item) => (
              <ScheduleCard key={item.id} item={item} signedIn={signedIn} />
            ))}
          </AutoGrid>
        </Section>
      )}

      {feed.moments.length > 0 && (
        <Section id="moments" title="Живые моменты" subtitle="Что происходит в эфирах прямо сейчас — подключайтесь в самый разгар">
          <AutoGrid min={230}>
            {feed.moments.map((moment) => (
              <MomentCard key={moment.id} moment={moment} />
            ))}
          </AutoGrid>
        </Section>
      )}
    </>
  );
}

/** Все эфиры в порядке рекомендаций, страницами. */
async function LiveTab({ page }: { page: number }) {
  const { streams, total } = await getRecommendedStreams(0, page * LIVE_PAGE_SIZE);
  if (total === 0) return <QuietBanner />;
  return (
    <>
      <BigStreams streams={streams} />
      {streams.length < total && (
        <Link href={`/?tab=live&page=${page + 1}`} scroll={false} className="more-link">
          Показать ещё {Math.min(LIVE_PAGE_SIZE, total - streams.length)}
        </Link>
      )}
    </>
  );
}

async function ClipsTab() {
  const clips = await getPopularClips();
  if (clips.length === 0) {
    return <SectionEmpty>Клипов пока нет. Нажмите «Клип» во время эфира — лучшие 30 секунд появятся здесь.</SectionEmpty>;
  }
  return (
    <AutoGrid min={300}>
      {clips.map((clip) => (
        <ClipCard key={clip.id} clip={clip} />
      ))}
    </AutoGrid>
  );
}

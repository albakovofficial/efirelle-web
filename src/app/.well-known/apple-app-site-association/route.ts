/**
 * Universal Links: ссылки efirelle.ru на эфир, клип и запись открываются сразу в приложении на iPhone и iPad,
 * если оно установлено (иначе — на сайте, как обычно). Apple забирает этот файл при установке приложения.
 * App ID = Team ID из Apple Developer + bundle id приложения (efirelle-ios, project.yml).
 */
const APP_ID = "LX28D9L98A.com.efirelle.app";

const association = {
  applinks: {
    details: [
      {
        appIDs: [APP_ID],
        components: [
          { "/": "/live/*", comment: "Эфир или канал; ?recording=<id> — запись эфира" },
          { "/": "/clip/*", comment: "Клип" },
        ],
      },
    ],
  },
};

export const dynamic = "force-static";

export function GET() {
  return new Response(JSON.stringify(association), {
    headers: { "Content-Type": "application/json", "Cache-Control": "public, max-age=3600" },
  });
}

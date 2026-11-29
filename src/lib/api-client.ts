"use client";

import type { ChannelAbout, ChannelLink, ChannelStatus, ChatPin, Clip, Emote, ModerationSettings, Prediction, PushStatus, ReportReason, ScheduledStream, Studio, Viewer } from "@/types";
import { apiRequest } from "./api-request";

export { ApiError } from "./api-request";

/** Картинка уходит телом запроса как есть — формат сервер проверяет по содержимому. */
function upload<T>(path: string, file: File, method = "PUT"): Promise<T> {
  return apiRequest<T>(path, { method, credentials: "same-origin", body: file, headers: { "content-type": file.type || "application/octet-stream" } });
}

/** Запросы к API из браузера. Cookie сессии отправляется автоматически. */
function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  return apiRequest<T>(path, {
    method,
    credentials: "same-origin",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

type AuthResult = { token: string; user: Viewer };

export const api = {
  /** Идёт ли сейчас свой эфир (из OBS или приложения) — для кнопки «В эфире» в шапке. */
  studioActivity: () =>
    call<{ items: { kind: string; id: string; who: string | null; text: string | null; at: string }[]; newFollowers: number }>("/api/studio/activity"),
  endStream: () => call<{ ok: true }>("/api/studio/end", "POST", {}),
  myLive: () => call<{ live: boolean; since: string | null; seconds: number | null; paused: boolean }>("/api/me/live"),
  register: (data: { email: string; password: string; username: string; displayName: string }) =>
    call<AuthResult>("/api/auth/register", "POST", data),
  login: (data: { email: string; password: string }) => call<AuthResult>("/api/auth/login", "POST", data),
  logout: () => call<{ ok: true }>("/api/auth/logout", "POST", {}),
  forgotPassword: (email: string) => call<{ ok: true }>("/api/auth/password/forgot", "POST", { email }),
  resetPassword: (data: { email: string; code: string; password: string }) =>
    call<AuthResult>("/api/auth/password/reset", "POST", data),
  deleteAccount: (password: string) => call<{ ok: true }>("/api/me", "DELETE", { password }),

  follow: (slug: string) => call<{ isFollowing: boolean; followers: number }>(`/api/channels/${slug}/follow`, "PUT"),
  unfollow: (slug: string) => call<{ isFollowing: boolean; followers: number }>(`/api/channels/${slug}/follow`, "DELETE"),

  vote: (predictionId: string, outcomeId: string) =>
    call<{ prediction: Prediction }>(`/api/predictions/${predictionId}/vote`, "POST", { outcomeId }),
  report: (messageId: string, reason: ReportReason) => call<{ ok: true }>(`/api/chat/messages/${messageId}/report`, "POST", { reason }),
  deleteMessage: (messageId: string) => call<{ ok: true }>(`/api/chat/messages/${messageId}`, "DELETE"),
  /** Закрепить сообщение: `minutes: null` — до конца эфира. */
  pin: (messageId: string, minutes: 5 | 30 | null) => call<{ pin: ChatPin }>(`/api/chat/messages/${messageId}/pin`, "PUT", { minutes }),
  unpin: (slug: string) => call<{ ok: true }>(`/api/channels/${slug}/chat/pin`, "DELETE"),
  block: (username: string) => call<{ ok: true }>(`/api/me/blocks/${username}`, "PUT"),
  unblock: (username: string) => call<{ ok: true }>(`/api/me/blocks/${username}`, "DELETE"),

  updateStudio: (settings: Studio["settings"]) => call<ChannelStatus>("/api/studio", "PATCH", settings),
  rotateStreamKey: () => call<{ streamKey: string }>("/api/studio/stream-key", "POST", {}),
  createPrediction: (data: { question: string; outcomes: string[]; durationSeconds: number }) =>
    call<{ prediction: Prediction }>("/api/studio/predictions", "POST", data),
  resolvePrediction: (id: string, outcomeId: string) =>
    call<{ prediction: Prediction }>(`/api/studio/predictions/${id}/resolve`, "POST", { outcomeId }),
  cancelPrediction: (id: string) => call<{ prediction: Prediction }>(`/api/studio/predictions/${id}/cancel`, "POST", {}),
  addMoment: (text: string) => call<{ moment: unknown }>("/api/studio/moments", "POST", { text }),
  ban: (username: string, minutes: number | null) => call<{ ok: true }>("/api/studio/bans", "POST", { username, minutes }),
  unban: (username: string) => call<{ ok: true }>(`/api/studio/bans/${username}`, "DELETE"),
  uploadAvatar: (file: File) => upload<{ avatarUrl: string }>("/api/me/avatar", file),
  removeAvatar: () => call<{ avatarUrl: null }>("/api/me/avatar", "DELETE"),
  uploadBanner: (file: File) => upload<{ bannerUrl: string }>("/api/studio/banner", file),
  removeBanner: () => call<{ bannerUrl: null }>("/api/studio/banner", "DELETE"),
  saveProgress: (recordingId: string, positionSeconds: number) =>
    call<{ ok: true }>(`/api/recordings/${recordingId}/progress`, "PUT", { positionSeconds }),
  updateModeration: (patch: Partial<Pick<ModerationSettings, "slowModeSeconds" | "followersOnly" | "blockedWords">>) =>
    call<ModerationSettings>("/api/studio/moderation", "PATCH", patch),
  updateAbout: (data: { description: string; links: ChannelLink[] }) => call<ChannelAbout>("/api/studio/profile", "PATCH", data),
  addEmote: (code: string, file: File) => upload<{ emote: Emote }>(`/api/studio/emotes?code=${encodeURIComponent(code)}`, file, "POST"),
  removeEmote: (code: string) => call<{ ok: true }>(`/api/studio/emotes/${code}`, "DELETE"),
  schedule: (data: { title: string; categoryId: string; startsAt: string }) =>
    call<{ scheduled: ScheduledStream }>("/api/studio/schedule", "POST", data),
  unschedule: (id: string) => call<{ ok: true }>(`/api/studio/schedule/${id}`, "DELETE"),
  remind: (id: string, on: boolean) =>
    call<{ isReminded: boolean; reminders: number }>(`/api/schedule/${id}/remind`, on ? "PUT" : "DELETE"),
  createClip: (slug: string, title: string) => call<{ clip: Clip }>(`/api/channels/${slug}/clips`, "POST", { title }),
  clip: (id: string) => call<{ clip: Clip }>(`/api/clips/${id}`),
  viewClip: (id: string) => call<{ ok: true }>(`/api/clips/${id}/view`, "POST", {}),
  deleteClip: (id: string) => call<{ ok: true }>(`/api/clips/${id}`, "DELETE"),
  deleteRecording: (id: string) => call<{ ok: true }>(`/api/recordings/${id}`, "DELETE"),
  setSaveRecordings: (save: boolean) => call<{ saveRecordings: boolean }>("/api/studio/recordings", "PUT", { save }),
  raid: (target: string) => call<{ ok: true; viewers: number }>("/api/studio/raid", "POST", { target }),

  resolveReport: (id: string, action: "dismiss" | "delete_message" | "ban_user") =>
    call<{ ok: true }>(`/api/admin/reports/${id}/resolve`, "POST", { action }),
  savePushKey: (data: { keyId: string; teamId: string; privateKey: string }) => call<PushStatus>("/api/admin/push", "PUT", data),
  setTranscode: (enabled: boolean) => call<{ enabled: boolean }>("/api/admin/transcode", "PUT", { enabled }),
  testPush: () => call<{ devices: number; sent: number }>("/api/admin/push/test", "POST", {}),
};

/** Адрес WebSocket чата канала на том же домене. */
export function chatSocketUrl(slug: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/api/channels/${slug}/ws`;
}

"use client";

/**
 * bus 183 U3 «Уведомления на экран» on the person's own page («Моя страница»), mockup view «Уведомления и календарь» card 1
 * (R0 01.12). One primary («Разрешить уведомления»), compact scale of bus 182 (text-fos-*, weights ≤ 600).
 *  - iPhone/iPad in Safari: notifications need the home-screen app first (iOS 16.4+) — the steps are shown instead.
 *  - Installing as an app: Chrome/Edge offer `beforeinstallprompt` → «Установить как приложение»; elsewhere a hint.
 *  - What arrives and when (the triggers of family-os/push.mjs) and the person's quiet hours (22:00 → their wake time).
 *  - bus 184: «Что присылать» (FamilyNotifyPrefs) — «Сразу / Сводка / Нет» per topic group.
 * The service answers for the viewer only; this browser is matched by its endpoint's SHA-256, never by the endpoint.
 */
import { useCallback, useEffect, useState } from "react";
import { BTN_PRIMARY, BTN_SECONDARY, OS_H2 } from "../lib/family-ui";
import { tx } from "../lib/typograph.mjs";
import type { OsPushStatus } from "../lib/family-os";
import { pushEnv, isIos, isStandalone, currentSubscription, endpointHash, enablePush, disablePushHere, type PushEnv } from "../lib/family-push";
import FamilyNotifyPrefs from "./FamilyNotifyPrefs";

type Lang = "EN" | "RU";
type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const T = {
  RU: {
    head: "Уведомления на экран",
    lead: "Напоминания «Устава дня» приходят прямо на экран телефона или компьютера — даже когда кабинет закрыт.",
    what: "Что приходит", whatList: ["подъём — в ваше время;", "за 15 минут до каждого дела распорядка;", "«План на завтра утверждён»;", "в 21:00 — что ещё не отмечено;", "родителям в 20:30 — утвердить план на завтра."],
    quiet: (from: string, to: string) => `Тихие часы: с ${from} до ${to} (до вашего подъёма) — ничего не приходит.`,
    off: "Уведомления на экран ещё не подключены в семейном кабинете. Как только их включат, здесь появится кнопка.",
    allow: "Разрешить уведомления", allowing: "Разрешаю…",
    on: "Включены на этом устройстве.", test: "Прислать проверочное", testSent: "Отправлено — посмотрите на экран.", testNone: "Не дошло: попробуйте выключить и включить снова.",
    disable: "Выключить на этом устройстве", disabled: "Выключены на этом устройстве.",
    devices: (n: number) => `Устройств с уведомлениями: ${n}.`, shared: "Выход из кабинета («Выйти») выключает уведомления на этом устройстве.",
    denied: "Уведомления запрещены в настройках браузера для kartel.org.uk. Разрешите их там и обновите страницу.",
    deniedNow: "Вы не разрешили уведомления. Их можно разрешить в настройках браузера для kartel.org.uk.",
    unsupported: "Этот браузер не умеет показывать уведомления. Откройте кабинет в Chrome, Edge, Firefox или Safari.",
    error: "Не получилось — попробуйте ещё раз.", rate: "Слишком часто — попробуйте через несколько минут.",
    iosHead: "На iPhone и iPad — сначала на экран «Домой»",
    iosSteps: ["Откройте эту страницу в Safari.", "Нажмите «Поделиться» (квадрат со стрелкой вверх).", "Выберите «На экран „Домой“» и нажмите «Добавить».", "Откройте KARTEL со значка на экране «Домой», войдите и вернитесь сюда — на «Мою страницу».", "Нажмите «Разрешить уведомления». Нужна iOS 16.4 или новее."],
    install: "Установить как приложение", installed: "Кабинет открыт как приложение.",
    installHint: "Кабинет можно поставить как приложение: в меню браузера — «Установить приложение» или «На экран „Домой“».",
  },
  EN: {
    head: "On-screen notifications",
    lead: "«Daily Charter» reminders arrive on your phone or computer screen — even when the cabinet is closed.",
    what: "What arrives", whatList: ["getting up — at your time;", "15 minutes before each item of the routine;", "«Tomorrow's plan is approved»;", "at 21:00 — what is still not ticked;", "for parents at 20:30 — approve tomorrow's plan."],
    quiet: (from: string, to: string) => `Quiet hours: ${from} to ${to} (until you get up) — nothing arrives.`,
    off: "On-screen notifications are not connected in the family cabinet yet. Once they are, a button appears here.",
    allow: "Allow notifications", allowing: "Allowing…",
    on: "On for this device.", test: "Send a test", testSent: "Sent — look at your screen.", testNone: "It did not arrive: try turning it off and on again.",
    disable: "Turn off on this device", disabled: "Off on this device.",
    devices: (n: number) => `Devices with notifications: ${n}.`, shared: "Signing out of the cabinet turns notifications off on this device.",
    denied: "Notifications are blocked in this browser's settings for kartel.org.uk. Allow them there and reload the page.",
    deniedNow: "You did not allow notifications. You can allow them in the browser's settings for kartel.org.uk.",
    unsupported: "This browser cannot show notifications. Open the cabinet in Chrome, Edge, Firefox or Safari.",
    error: "Could not do that — please try again.", rate: "Too often — try again in a few minutes.",
    iosHead: "On iPhone and iPad — add it to the Home Screen first",
    iosSteps: ["Open this page in Safari.", "Tap «Share» (the square with an arrow).", "Choose «Add to Home Screen» and tap «Add».", "Open KARTEL from its Home Screen icon, sign in and come back here — to «My page».", "Tap «Allow notifications». iOS 16.4 or later is needed."],
    install: "Install as an app", installed: "The cabinet is open as an app.",
    installHint: "You can install the cabinet as an app: in the browser menu — «Install app» or «Add to Home Screen».",
  },
} as const;

const TEXT = "text-fos-body text-[var(--foreground)]";
const SUB = "text-fos-sm text-[var(--text-secondary)]";

export default function FamilyPush({ lang, publicKey }: { lang: Lang; publicKey: string | null }) {
  const t = tx(T, lang);
  const [env, setEnv] = useState<PushEnv | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | null>(null);
  const [status, setStatus] = useState<OsPushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [install, setInstall] = useState<InstallPrompt | null>(null);
  const [standalone, setStandalone] = useState(false);

  const load = useCallback(async () => {
    const e = pushEnv();
    // the push API is touched only once notifications are allowed: nothing can be subscribed before that, and WebKit
    // stalls the page on getSubscription() while the permission is still «default» (seen in the U3 harness)
    const sub = e === "ok" && Notification.permission === "granted" ? await currentSubscription() : null;
    const h = sub ? await endpointHash(sub.endpoint) : null;
    const r = await fetch(`/api/family-os/push/status${h ? `?h=${h}` : ""}`, { credentials: "same-origin", cache: "no-store" }).catch(() => null);
    const st = r?.ok ? ((await r.json().catch(() => null)) as OsPushStatus | null) : null;
    setEnv(e); setStandalone(isStandalone()); setPerm(e === "ok" ? Notification.permission : null); setStatus(st);
  }, []);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);
  useEffect(() => {
    const on = (e: Event) => { e.preventDefault(); setInstall(e as InstallPrompt); };
    window.addEventListener("beforeinstallprompt", on);
    return () => window.removeEventListener("beforeinstallprompt", on);
  }, []);
  if (!env) return null;

  const live = Boolean(publicKey && status?.enabled);
  const here = live && perm === "granted" && status?.this_device === true;
  const allow = async () => {
    if (!publicKey) return;
    setBusy(true); setMsg("");
    const r = await enablePush(publicKey);
    setBusy(false);
    setMsg(r === "ok" ? "" : r === "denied" ? t.deniedNow : t.error);
    await load();
  };
  const test = async () => {
    setBusy(true); setMsg("");
    const r = await fetch("/api/family-os/push/test", { method: "POST", headers: { "content-type": "application/json" }, body: "{}", credentials: "same-origin", cache: "no-store" }).catch(() => null);
    const j = r?.ok ? ((await r.json().catch(() => null)) as { ok?: number } | null) : null;
    setBusy(false);
    setMsg(r?.status === 429 ? t.rate : j?.ok ? t.testSent : r?.ok ? t.testNone : t.error);
  };
  const disable = async () => { setBusy(true); const ok = await disablePushHere(); setBusy(false); setMsg(ok ? t.disabled : t.error); await load(); };
  const doInstall = async () => { if (!install) return; await install.prompt(); await install.userChoice.catch(() => null); setInstall(null); };

  return (
    <section id="push" aria-labelledby="push-h" data-push="" className="mt-12 scroll-mt-24">
      <h2 id="push-h" className={OS_H2}>{t.head}</h2>
      <p className={`${SUB} mt-2 max-w-[60ch]`}>{t.lead}</p>

      {!live ? (
        <p data-push-state="off" className={`${TEXT} mt-3`}>{t.off}</p>
      ) : env === "ios-browser" ? (
        <div data-push-state="ios" className="mt-3">
          <h3 className="text-fos-h2 font-semibold text-[var(--foreground)]">{t.iosHead}</h3>
          <ol className={`${TEXT} mt-2 list-decimal space-y-1 pl-5`}>{t.iosSteps.map((s) => <li key={s}>{s}</li>)}</ol>
        </div>
      ) : env === "unsupported" ? (
        <p data-push-state="unsupported" className={`${TEXT} mt-3`}>{t.unsupported}</p>
      ) : perm === "denied" ? (
        <p data-push-state="denied" className={`${TEXT} mt-3`}>{t.denied}</p>
      ) : here ? (
        <div data-push-state="on" className="mt-3">
          <p className={TEXT}>{t.on}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={test}>{t.test}</button>
            <button type="button" className={BTN_SECONDARY} disabled={busy} onClick={disable}>{t.disable}</button>
          </div>
        </div>
      ) : (
        <div data-push-state="ask" className="mt-3">
          <button type="button" className={BTN_PRIMARY} disabled={busy} onClick={allow}>{busy ? t.allowing : t.allow}</button>
        </div>
      )}
      {msg && <p role="status" aria-live="polite" className={`${SUB} mt-2`}>{msg}</p>}

      {live && (
        <div className="mt-4">
          <h3 className="text-fos-h2 font-semibold text-[var(--foreground)]">{t.what}</h3>
          <ul className={`${TEXT} mt-1 list-disc space-y-0.5 pl-5`}>{t.whatList.map((s) => <li key={s}>{s}</li>)}</ul>
          {status && <p className={`${SUB} mt-2`}>{t.quiet(status.quiet.from, status.quiet.to)}</p>}
          {status && status.devices.length > 0 && <p className={`${SUB} mt-1`}>{t.devices(status.devices.length)} {t.shared}</p>}
        </div>
      )}
      {/* bus 184 § A 3: «Сразу / Сводка / Нет» per topic group (R0 also gets the Пульт groups) */}
      {live && status && <FamilyNotifyPrefs lang={lang} quietTo={status.quiet.to} />}

      {/* Installing the cabinet as an app (its own manifest, /family-*.webmanifest). iOS installs from the Share menu (above). */}
      {standalone ? <p className={`${SUB} mt-3`}>{t.installed}</p>
        : install ? <button type="button" className={`${BTN_SECONDARY} mt-3`} onClick={doInstall}>{t.install}</button>
        : !isIos() && <p className={`${SUB} mt-3`}>{t.installHint}</p>}
    </section>
  );
}

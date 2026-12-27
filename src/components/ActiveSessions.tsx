"use client";

import React, { useCallback, useEffect, useState } from "react";
import { MonitorSmartphone } from "lucide-react";
import * as api from "@/lib/api";
import { formatWhen } from "@/lib/format";
import type { AuthSessionView } from "@/lib/types";

/** The devices signed in to this account, with a way to sign out any of the others. */
export default function ActiveSessions() {
  const [devices, setDevices] = useState<AuthSessionView[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; bad: boolean } | null>(null);

  const load = useCallback(async () => {
    const res = await api.listDevices();
    if (res.ok) setDevices(res.data.sessions);
    else setMessage({ text: `Could not load your devices. ${res.error}`, bad: true });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const end = async (which: { id: string } | { others: true }) => {
    setBusy("id" in which ? which.id : "others");
    setMessage(null);
    const res = await api.endDevices(which);
    // 404 means it was already signed out elsewhere: the fresh list says so on its own.
    if (res.ok) {
      setMessage({ text: res.data.ended === 1 ? "1 device signed out." : `${res.data.ended} devices signed out.`, bad: false });
    } else if (res.status !== 404) {
      setMessage({ text: `Could not sign out that device. ${res.error}`, bad: true });
    }
    await load();
    setBusy(null);
  };

  const others = devices?.filter((d) => !d.isCurrent) ?? [];

  return (
    <section className="card p-5" aria-labelledby="sessions-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="sessions-title" className="section-title">
            Active sessions
          </h2>
          <p className="text-[13px] text-ink-2">Devices signed in to your account. Sign out any you do not recognise.</p>
        </div>
        {others.length > 0 && (
          <button type="button" onClick={() => void end({ others: true })} disabled={busy !== null} className="btn btn-secondary btn-sm">
            {busy === "others" ? "Signing out" : "Sign out other devices"}
          </button>
        )}
      </div>

      {message && (
        <p role={message.bad ? "alert" : "status"} className={`mt-3 text-[13px] ${message.bad ? "text-bad" : "text-ink-2"}`}>
          {message.text}
        </p>
      )}

      {devices === null ? (
        !message && <p className="mt-3 text-[13px] text-ink-3">Loading your devices…</p>
      ) : (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 items-start gap-3">
                <MonitorSmartphone className="mt-0.5 shrink-0 text-ink-3" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-ink">{d.device ?? "Device not recorded"}</p>
                  <p className="meta mt-0.5">
                    {d.isCurrent ? "This device" : `Last used ${formatWhen(d.lastSeenAt ?? d.createdAt)}`}
                    {d.ipHint && ` · ${d.ipHint}`}
                    {` · Signed in ${formatWhen(d.createdAt)}`}
                  </p>
                </div>
              </div>
              {!d.isCurrent && (
                <button
                  type="button"
                  onClick={() => void end({ id: d.id })}
                  disabled={busy !== null}
                  className="btn btn-ghost btn-sm shrink-0"
                  aria-label={`Sign out ${d.device ?? "this device"}`}
                >
                  {busy === d.id ? "Signing out" : "Sign out"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

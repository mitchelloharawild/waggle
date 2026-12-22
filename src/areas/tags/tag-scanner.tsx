"use client";

/** The camera, reading tags of this group, with a way to type the number instead. Works without reception. */
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState } from "react";
import { useAssetName } from "@/areas/inspect/text";
import { action, Card } from "@/components/hive/screen";
import { Input } from "@/components/ui/input";
import { useHive } from "@/lib/client/hive-store";
import { resolveScan } from "@/lib/hive/resolve";
import { scannedToken } from "@/lib/tags";
import { cn } from "@/lib/utils";
import { partsNumbered } from "./parts";
import { usePlace } from "./place";
import { qrReader } from "./qr-reader";

const EVERY_MS = 200;
/** The same code is not looked up again within this time. */
const REPEAT_MS = 3000;

export interface TagScannerProps {
  onAsset: (assetId: string) => void;
  /** Without it, a blank tag only shows a message. */
  onBlank?: (token: string) => void;
  onCancel: () => void;
}

type Camera = "starting" | "on" | "denied" | "missing" | "failed";
type Message = "foreign" | "checking" | "unknown" | "revoked" | "blank";

export function TagScanner({ onAsset, onBlank, onCancel }: TagScannerProps) {
  const t = useTranslations("tags.scanner");
  const { data, store } = useHive();
  const video = useRef<HTMLVideoElement>(null);
  const [camera, setCamera] = useState<Camera>("starting");
  const [attempt, setAttempt] = useState(0);
  const [message, setMessage] = useState<Message | null>(null);
  const last = useRef({ text: "", at: 0 });

  async function read(text: string): Promise<boolean> {
    if (text === last.current.text && Date.now() - last.current.at < REPEAT_MS) return false;
    last.current = { text, at: Date.now() };
    const token = scannedToken(text, window.location.origin);
    if (!token) {
      setMessage("foreign");
      return false;
    }
    let result = resolveScan(data.hive, token);
    if (result.kind === "unknown") {
      // It may have been made since this phone last had reception.
      setMessage("checking");
      await store.refresh().catch(() => {});
      result = resolveScan(store.getView().data?.hive ?? data.hive, token);
    }
    last.current.at = Date.now();
    if (result.kind === "colony" || result.kind === "asset") onAsset(result.asset.id);
    else if (result.kind === "blank" && onBlank) onBlank(token);
    else {
      setMessage(result.kind);
      return false;
    }
    return true;
  }
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) return setCamera("missing");
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
      } catch (e) {
        const { name } = e as DOMException;
        if (alive) setCamera(name === "NotAllowedError" ? "denied" : name === "NotFoundError" ? "missing" : "failed");
        return;
      }
      const element = video.current;
      if (!alive || !element) return stream.getTracks().forEach((track) => track.stop());
      element.srcObject = stream;
      await element.play().catch(() => {});
      const decode = await qrReader();
      if (!alive) return;
      setCamera("on");
      const look = async () => {
        const text = element.readyState >= 2 && element.videoWidth ? await decode(element).catch(() => null) : null;
        if (!alive || (text && (await latest.current(text))) || !alive) return;
        timer = setTimeout(() => void look(), EVERY_MS);
      };
      void look();
    }
    void start();
    // Phones may end the camera while another app is in front.
    const resume = () => {
      if (document.visibilityState === "visible" && stream?.getTracks().some((track) => track.readyState === "ended")) setAttempt((n) => n + 1);
    };
    document.addEventListener("visibilitychange", resume);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [attempt]);

  const running = camera === "on" || camera === "starting";
  return (
    <div className="flex flex-col gap-3.5">
      <div className={cn("relative overflow-hidden rounded-[14px] bg-black", !running && "hidden")}>
        <video ref={video} muted playsInline aria-label={t("camera")} className="aspect-square w-full object-cover" />
        <div aria-hidden className="absolute inset-[18%] rounded-[14px] border-4 border-honey" />
      </div>
      <p role="status" className="min-h-6">
        {message ? t(message) : t(camera)}
      </p>
      {!running && (
        <button
          type="button"
          className={action({ kind: "plain" })}
          onClick={() => {
            setCamera("starting");
            setAttempt((n) => n + 1);
          }}
        >
          {t("again")}
        </button>
      )}
      <TypedNumber onAsset={onAsset} />
      <button type="button" className={action({ kind: "plain" })} onClick={onCancel}>
        {t("cancel")}
      </button>
    </div>
  );
}

/** Finds a part by the number printed on it. Two parts may carry the same one. */
function TypedNumber({ onAsset }: { onAsset: (assetId: string) => void }) {
  const t = useTranslations("tags.scanner");
  const { data } = useHive();
  const name = useAssetName();
  const place = usePlace();
  const id = useId();
  const [typed, setTyped] = useState("");
  const [searched, setSearched] = useState<string | null>(null);
  const found = searched === null ? [] : partsNumbered(data.hive.assets, searched);
  return (
    <Card>
      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!typed.trim()) return;
          const matches = partsNumbered(data.hive.assets, typed);
          if (matches.length === 1) onAsset(matches[0].id);
          else setSearched(typed);
        }}
      >
        <label htmlFor={id} className="font-bold">
          {t("number")}
        </label>
        <div className="flex gap-2.5">
          <Input id={id} value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={12} className="h-[52px] flex-1 rounded-[10px] text-lg md:text-lg" />
          <button type="submit" className={cn(action({ kind: "plain" }), "min-w-24")}>
            {t("find")}
          </button>
        </div>
      </form>
      <div role="status">
        {searched !== null && found.length === 0 && t("noNumber", { number: searched.trim() })}
        {found.length > 1 && t("several")}
      </div>
      {found.length > 1 && (
        <ul className="flex flex-col gap-2">
          {found.map((asset) => (
            <li key={asset.id}>
              <button type="button" className={cn(action({ kind: "plain" }), "w-full justify-between")} onClick={() => onAsset(asset.id)}>
                {name(asset)}
                <span className="text-sm font-normal">{place(asset)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

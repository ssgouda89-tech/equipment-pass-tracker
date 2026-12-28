import React, { useEffect, useRef, useState } from "react";
import { Html5QrcodeScanner } from "html5-qrcode";
import { CameraOff } from "lucide-react";

export default function Scanner({ onFound }) {
  const [cameraError, setCameraError] = useState("");
  const onFoundRef = useRef(onFound);
  onFoundRef.current = onFound;

  useEffect(() => {
    const containerId = "qr-reader";
    const el = document.getElementById(containerId);
    if (!el) return;

    let cancelled = false;
    let scanner = null;
    let handled = false;

    try {
      scanner = new Html5QrcodeScanner(
        containerId,
        {
          fps: 10,
          qrbox: { width: 220, height: 220 },
          rememberLastUsedCamera: true,
        },
        false
      );

      scanner.render(
        (text) => {
          if (cancelled || handled) return;
          handled = true;
          let id = text.trim();
          try {
            const url = new URL(text);
            id = url.searchParams.get("equipment") || url.pathname.split("/").filter(Boolean).pop() || text;
          } catch {
            // Plain code text
          }
          if (id) {
            Promise.resolve(scanner.clear()).catch(() => {});
            onFoundRef.current(id.trim());
          }
        },
        () => {
          // Per-frame decode misses are expected while aiming
        }
      );
    } catch {
      setCameraError("Camera preview is unavailable in this browser. Enter the equipment code on the right.");
    }

    return () => {
      cancelled = true;
      if (scanner) {
        scanner.clear().catch(() => {});
      }
      if (el) el.innerHTML = "";
    };
  }, []);

  if (cameraError) {
    return (
      <div className="empty compact">
        <CameraOff size={28} />
        <p>{cameraError}</p>
      </div>
    );
  }

  return (
    <div>
      <div id="qr-reader" className="scanner-box" />
      <p className="muted tiny mt">
        Allow camera access when prompted (requires HTTPS or localhost). No camera? Enter the equipment code manually.
      </p>
    </div>
  );
}

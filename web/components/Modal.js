"use client";
import { useEffect } from "react";

/** Centered popup. Closes on Esc, backdrop click or the X button; the page behind does not scroll while it is open. */
export default function Modal({ title, onClose, children, wide }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = prev; };
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="ghost sm" onClick={onClose} aria-label="Close">✕ Close</button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

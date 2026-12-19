import { useEffect, useState } from "react";

/**
 * The map column. On wide screens it's a sticky full-height map beside the panel.
 * On phones it's a short peek above the panel that expands to fill the screen;
 * it opens by itself while the next tap on the map picks a point.
 */
export default function MapSheet({ children, picking = false, onCancelPick }) {
  const [open, setOpen] = useState(false);
  const isOpen = open || picking;

  useEffect(() => {
    document.documentElement.classList.toggle("map-open", isOpen);
    return () => document.documentElement.classList.remove("map-open");
  }, [isOpen]);

  function toggle() {
    if (picking) return onCancelPick?.();
    setOpen(!isOpen);
  }

  return (
    <div className={`split__map mapsheet ${isOpen ? "is-open" : ""}`}>
      {children}
      <button type="button" className="mapsheet__toggle" aria-expanded={isOpen} onClick={toggle}>
        {picking ? "Cancel" : isOpen ? (
          <><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 6h12M4 10h12M4 14h12" /></svg>Show list</>
        ) : (
          <><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3 2 5v12l5-2 6 2 5-2V3l-5 2-6-2ZM7 3v12M13 5v12" /></svg>Expand map</>
        )}
      </button>
    </div>
  );
}

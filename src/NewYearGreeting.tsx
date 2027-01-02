import { useEffect, useState } from "react";
import { X } from "lucide-react";
import "./new-year-greeting.css";

// Nigeria (WAT): from midnight Jan 1 to midnight Jan 26, 2027.
const START = Date.parse("2027-01-01T00:00:00+01:00");
const END = Date.parse("2027-01-26T00:00:00+01:00");
const SESSION_KEY = "bidzy:zenix-new-year-2027:seen";
let seenInMemory = false;

export function NewYearGreeting() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const now = Date.now();
    if (now < START || now >= END || seenInMemory) return;
    try {
      if (sessionStorage.getItem(SESSION_KEY)) return;
      sessionStorage.setItem(SESSION_KEY, "1");
    } catch {
      // A browser which disallows storage must still be usable.
    }
    seenInMemory = true;
    setVisible(true);
    const timeout = window.setTimeout(() => setVisible(false), Math.min(5000, END - now));
    return () => window.clearTimeout(timeout);
  }, []);
  if (!visible) return null;
  return (
    <aside className="ny2027" aria-label="Seasonal greeting" data-testid="new-year-greeting">
      <div className="ny2027-decoration" aria-hidden="true">
        <span>20</span><span>27</span>
      </div>
      <div className="ny2027-copy" role="status">
        <small>NEW YEAR • NEW POSSIBILITIES</small>
        <h2>Happy New Year!</h2>
        <p>Wishing everyone at Bidzy Computers Limited a prosperous 2027.</p>
        <strong>From Zenix SwiftMint Technologies Limited</strong>
      </div>
      <button type="button" className="ny2027-close" aria-label="Dismiss New Year greeting" onClick={() => setVisible(false)}><X size={19} /></button>
    </aside>
  );
}

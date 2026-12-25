import { useEffect, useRef, useState } from "react";
import { Check, RefreshCw, X } from "lucide-react";
import { api, date, money } from "../api";
import { ErrorBox } from "../components";
import type { Quote } from "../types";
import { UNIVERSE } from "../types";
const FEE_RATE = 0.001,
  MIN_FEE = 1;
/** Largest whole quantity (fractions only below one share) payable from budget. */
function affordable(budget: number, unit: number) {
  const raw = Math.min(budget / (1 + FEE_RATE), budget - MIN_FEE) / unit;
  if (raw <= 0) return 0;
  return raw >= 1 ? Math.floor(raw) : Math.floor(raw * 1e4) / 1e4;
}
export function TradeModal({
  initial,
  onClose,
  onSuccess,
}: {
  initial: { symbol: string; side: "buy" | "sell" };
  onClose: () => void;
  onSuccess: (message: string) => void;
}) {
  const [symbol, setSymbol] = useState(initial.symbol),
    [side, setSide] = useState(initial.side),
    [quantity, setQuantity] = useState(""),
    [quote, setQuote] = useState<Quote | null>(null),
    [quoteError, setQuoteError] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const modalRef = useRef<HTMLElement>(null);
  useEffect(() => {
    let live = true;
    setQuote(null);
    setQuoteError("");
    setError("");
    api<Quote>("/quote/" + symbol)
      .then((q) => {
        if (live) setQuote(q);
      })
      .catch((e) => {
        if (live) setQuoteError(e.message);
      });
    return () => {
      live = false;
    };
  }, [symbol]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = "";
      previous?.focus?.();
    };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
      if (e.key === "Tab") {
        const controls = Array.from(
          modalRef.current?.querySelectorAll<HTMLElement>(
            "button:not(:disabled), input, select",
          ) ?? [],
        );
        const first = controls[0],
          last = controls.at(-1);
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last?.focus();
        }
        if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);
  const count = Number(quantity),
    unit = quote ? quote.price * quote.fx : 0,
    amount = count * unit,
    fee = count > 0 ? Math.max(MIN_FEE, amount * FEE_RATE) : 0,
    cashAfter = quote
      ? quote.cash + (side === "buy" ? -(amount + fee) : amount - fee)
      : 0;
  const problem =
    !quote || !(count > 0)
      ? ""
      : side === "buy" && cashAfter < -1e-8
        ? `Dafür fehlen dir ${money(-cashAfter)}.`
        : side === "sell" && count > quote.held + 1e-8
          ? `Du besitzt nur ${quote.held.toLocaleString("de-DE", { maximumFractionDigits: 6 })} Stück.`
          : "";
  const preset = (share: number) => {
    if (!quote) return;
    const n =
      side === "buy"
        ? affordable(quote.cash * share, unit)
        : share === 1
          ? quote.held
          : Math.floor(quote.held * share * 1e4) / 1e4;
    setQuantity(n > 0 ? String(n) : "");
  };
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/trades", { symbol, side, quantity: count });
      onSuccess(
        `${side === "buy" ? "Kauf" : "Verkauf"} ausgeführt: ${count.toLocaleString("de-DE", { maximumFractionDigits: 6 })} × ${UNIVERSE[symbol]} für ${money(amount)}.`,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <section
        ref={modalRef}
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="trade-title"
      >
        <button
          className="modal-close"
          aria-label="Schließen"
          disabled={busy}
          onClick={onClose}
        >
          <X size={20} />
        </button>
        <h2 id="trade-title">
          {UNIVERSE[symbol]} {side === "buy" ? "kaufen" : "verkaufen"}
        </h2>
        <p>Simulierter Auftrag in deinem Portfolio, kein echtes Geld.</p>
        <form onSubmit={submit}>
          <div className="side-switch" role="group" aria-label="Auftragsart">
            {(["buy", "sell"] as const).map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={side === s}
                className={side === s ? "active" : ""}
                onClick={() => {
                  setSide(s);
                  setQuantity("");
                }}
              >
                {s === "buy" ? "Kaufen" : "Verkaufen"}
              </button>
            ))}
          </div>
          <label>
            Unternehmen
            <select
              value={symbol}
              onChange={(e) => {
                setSymbol(e.target.value);
                setQuantity("");
              }}
            >
              {Object.entries(UNIVERSE).map(([s, n]) => (
                <option key={s} value={s}>
                  {n} · {s}
                </option>
              ))}
            </select>
          </label>
          <label>
            Stückzahl
            <input
              autoFocus
              type="number"
              inputMode="decimal"
              min="0"
              max="1000000"
              step="any"
              required
              placeholder="z. B. 10"
              value={quantity}
              aria-describedby="trade-problem"
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
          <div className="presets">
            <span>
              {side === "buy" ? "Anteil am Guthaben" : "Anteil am Bestand"}
            </span>
            {[0.1, 0.25, 0.5, 1].map((s) => (
              <button
                type="button"
                key={s}
                disabled={!quote || (side === "sell" && !quote.held)}
                onClick={() => preset(s)}
              >
                {s === 1 ? "Max." : `${s * 100} %`}
              </button>
            ))}
          </div>
          {quoteError ? (
            <ErrorBox
              title="Handel gerade nicht möglich"
              message={quoteError}
            />
          ) : (
            <div className="trade-summary">
              <span>
                Kurs {quote ? `vom ${date(quote.date)}` : ""}
                <strong>
                  {quote
                    ? `${money(quote.price, quote.currency)} ≈ ${money(unit)}`
                    : "Wird geladen …"}
                </strong>
              </span>
              <span>
                Auftragswert<strong>{money(quote ? amount : undefined)}</strong>
              </span>
              <span>
                Gebühr (0,1 %, mind. 1 €)
                <strong>{money(quote ? fee : undefined)}</strong>
              </span>
              <span className="trade-total">
                {side === "buy" ? "Gesamtkosten" : "Erlös"}
                <strong>
                  {money(
                    quote
                      ? side === "buy"
                        ? amount + fee
                        : amount - fee
                      : undefined,
                  )}
                </strong>
              </span>
              <span>
                Guthaben danach
                <strong>{money(quote ? cashAfter : undefined)}</strong>
              </span>
              {!!quote?.held && (
                <span>
                  Aktueller Bestand
                  <strong>
                    {quote.held.toLocaleString("de-DE", {
                      maximumFractionDigits: 6,
                    })}{" "}
                    Stück
                  </strong>
                </span>
              )}
            </div>
          )}
          <p id="trade-problem" className="trade-problem" role="status">
            {problem}
          </p>
          {error && <ErrorBox title="Auftrag abgelehnt" message={error} />}
          <button
            className="button primary full-width"
            disabled={busy || !quote || !(count > 0) || !!problem}
          >
            {busy ? (
              <>
                <RefreshCw className="spin" size={15} />
                Wird ausgeführt …
              </>
            ) : (
              <>
                <Check size={16} />
                {side === "buy" ? "Virtuell kaufen" : "Virtuell verkaufen"}
              </>
            )}
          </button>
          <p className="fineprint">
            Ausgeführt wird zum letzten gemeinsamen Tagesschluss von Aktie,
            EUR/USD und SPY. Steuern und Slippage werden nicht simuliert.
          </p>
        </form>
      </section>
    </div>
  );
}

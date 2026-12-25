"""Export only public market data. Never export portfolios, forecasts or DB files."""

import json
import sys
import time
from dataclasses import replace
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
SCHEMA = 2


def common_day(series):
    """Latest date on which every series has a complete candle."""
    return max(set.intersection(*({b.date for b in s.bars} for s in series.values())))


def align(series):
    """Cut all series to one shared cutoff. The FX day ends hours after US trading;
    without this an evening export would mix different cutoffs."""
    day = common_day(series)
    return {
        symbol: replace(s, bars=[b for b in s.bars if b.date <= day])
        for symbol, s in series.items()
    }


def build_payload(series):
    """Pure transformation of real provider series into the published document."""
    from backend.analysis import summary
    from backend.models import BENCHMARK, MODEL_VERSION, UNIVERSE, now

    series = align(series)
    stocks = []
    for symbol, (name, sector) in UNIVERSE.items():
        stock = dict(summary(series[symbol]), name=name, sector=sector)
        # The browser derives the chart from `series`; do not ship it three times.
        del stock["history"]
        stocks.append(stock)
    stocks.sort(key=lambda row: row["score"], reverse=True)
    details = {
        stock["symbol"]: {
            "fundamentals": {
                "error": "In der öffentlichen Pages-Version ist keine verlässliche Fundamentaldatenquelle angebunden.",
                "source": "Keine Daten verfügbar",
                "fetched_at": now(),
            },
            "opportunities": [
                ("Positiver" if stock["long"] > 0 else "Negativer")
                + " langfristiger Trend",
                ("Positives" if stock["medium"] > 0 else "Negatives")
                + " mittelfristiges Momentum",
            ],
            "risks": [
                f"Historische annualisierte Volatilität: {stock['volatility']:.1f} %".replace(
                    ".", ","
                ),
                "Einzelaktien- und USD/EUR-Währungsrisiko",
                "Historische Signale sind keine validierten Prognosen.",
            ],
        }
        for stock in stocks
    }
    published = {}
    for symbol, s in series.items():
        row = s.dict()
        for b in row["bars"]:
            b["close"] = round(b["close"], 6)
            b["adjusted"] = round(b["adjusted"], 6)
        published[symbol] = row
    return {
        "schema": SCHEMA,
        "generated_at": now(),
        "date": stocks[0]["date"],
        "dashboard": {
            "stocks": stocks,
            "errors": [],
            "universe": list(UNIVERSE),
            "model": MODEL_VERSION,
            "benchmark": BENCHMARK,
            "monitoring": {"enabled": False, "reason": "Keine Hintergrundüberwachung"},
        },
        "details": details,
        "series": published,
    }


def fetch(provider, symbols, attempts=4, pause=60):
    """Retry a few times with pauses; a persistent failure aborts the export."""
    from backend.models import DomainError

    result = {}
    for symbol in symbols:
        for attempt in range(1, attempts + 1):
            try:
                result[symbol] = provider.series(symbol)
                break
            except DomainError as e:
                if attempt == attempts:
                    raise
                print(f"{symbol}: {e} Neuer Versuch folgt.", file=sys.stderr)
                provider.failures.pop(symbol, None)
                time.sleep(pause * attempt)
    return result


def write(payload, destination):
    """Replace atomically, and only when there is a newer trading day."""
    if destination.is_file():
        old = json.loads(destination.read_text(encoding="utf-8"))
        old_day = old.get("date") or old["dashboard"]["stocks"][0]["date"]
        if old["schema"] == SCHEMA and payload["date"] <= old_day:
            print(f"Kein neuerer Kurstag als {old_day}. Datei bleibt unverändert.")
            return False
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_suffix(".tmp")
    temporary.write_text(
        json.dumps(payload, ensure_ascii=False, allow_nan=False, separators=(",", ":")),
        encoding="utf-8",
    )
    temporary.replace(destination)
    print(
        f"Öffentlicher Datenstand exportiert: {len(payload['details'])} Aktien, "
        f"Kurstag {payload['date']}. Keine Nutzerdaten."
    )
    return True


def export(destination=None):
    from backend.models import BENCHMARK, UNIVERSE
    from backend.provider import YahooProvider
    from backend.repository import SQLiteRepository

    repo = SQLiteRepository(str(ROOT / ".data/pages-market-cache.sqlite3"))
    series = fetch(YahooProvider(repo), [*UNIVERSE, BENCHMARK, "EURUSD=X"])
    return write(
        build_payload(series), Path(destination or ROOT / "public/data/market.json")
    )


if __name__ == "__main__":
    export()

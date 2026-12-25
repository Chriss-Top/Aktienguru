import { useRef, useState } from "react";
import { Download, RotateCcw, Upload } from "lucide-react";
import { api } from "../api";
import { ErrorBox } from "../components";
/** Browser version only: localStorage has no other backup or device sync. */
export function BackupPanel({ onChange }: { onChange: (m: string) => void }) {
  const file = useRef<HTMLInputElement>(null),
    [error, setError] = useState("");
  async function run(action: () => Promise<void>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const save = () =>
    run(async () => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(await api("/backup"), null, 1)], {
          type: "application/json",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `guru-sicherung-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  const restore = (f: File) =>
    run(async () => {
      let data: unknown;
      try {
        data = JSON.parse(await f.text());
      } catch {
        throw Error("Diese Datei ist keine gültige Guru-Sicherung.");
      }
      if (
        !confirm(
          "Sicherung einspielen? Alle Portfolios und Hypothesen in diesem Browser werden dadurch ersetzt.",
        )
      )
        return;
      await api("/restore", data);
      onChange("Sicherung eingespielt.");
    });
  const reset = () =>
    run(async () => {
      if (
        !confirm(
          "Portfolio zurücksetzen? Alle deine Transaktionen werden gelöscht und du startest wieder mit 100.000 €. Guru-Portfolios und Prognosen bleiben erhalten.",
        )
      )
        return;
      await api("/reset", {});
      onChange("Portfolio zurückgesetzt. Startkapital: 100.000 €.");
    });
  return (
    <section className="panel">
      <h2>Deine Daten</h2>
      <p>
        Portfolios und Prognosen liegen nur in diesem Browser. Mit einer
        Sicherung schützt du sie vor dem Löschen der Website-Daten und nimmst
        sie auf ein anderes Gerät mit.
      </p>
      <div className="backup-actions">
        <button className="button secondary" onClick={save}>
          <Download size={15} />
          Sicherung herunterladen
        </button>
        <button
          className="button secondary"
          onClick={() => file.current?.click()}
        >
          <Upload size={15} />
          Sicherung einspielen
        </button>
        <button className="button secondary danger" onClick={reset}>
          <RotateCcw size={15} />
          Portfolio zurücksetzen
        </button>
        <input
          ref={file}
          type="file"
          accept="application/json,.json"
          hidden
          aria-label="Sicherungsdatei auswählen"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void restore(f);
          }}
        />
      </div>
      {error && <ErrorBox title="Das hat nicht geklappt" message={error} />}
    </section>
  );
}

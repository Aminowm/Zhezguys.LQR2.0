import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useT } from "../../i18n";
import { copyText } from "../../lib/browser";

export default function CopyButton({ text, title, suffix }: { text: string | (() => string); title?: string; suffix?: string }) {
  const t = useT();
  const [state, setState] = useState<"" | "ok" | "bad">("");
  return (
    <button
      type="button"
      className="btn sm"
      title={title}
      style={{ alignSelf: "flex-start" }}
      onClick={async () => {
        setState((await copyText(typeof text === "string" ? text : text())) ? "ok" : "bad");
        setTimeout(() => setState(""), 1800);
      }}
    >
      {state === "ok" ? <Check size={15} /> : <Copy size={15} />}
      <span role="status">{state === "ok" ? t("common.copied") : state === "bad" ? t("common.copyBad") : t("common.copy")}</span>
      {suffix}
    </button>
  );
}

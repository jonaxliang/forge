import { ForgeInput } from "@forge/ui";
import { getMessages, type Locale } from "../../i18n";

export function ProjectIdField({ locale }: { locale: Locale }) {
  const copy = getMessages(locale).setup;
  return (
    <label>
      {copy.projectIdLabel}
      <ForgeInput name="shortId" autoCapitalize="none" spellCheck={false}
        maxLength={64} pattern="[A-Za-z0-9][A-Za-z0-9\-]{0,63}"
        title={copy.projectIdHint} placeholder={copy.projectIdPlaceholder} />
    </label>
  );
}

export function readProjectId(form: HTMLFormElement) {
  return new FormData(form).get("shortId")?.toString() || undefined;
}

import { APP_NAME, DATA_CREDIT, DISCLAIMER } from "@/config/app";

export default function PrivacyPage() {
  return (
    <article className="pk-binder pk-privacy">
      <h1 className="pk-logo pk-logo-small">Privacy</h1>
      <p>
        {APP_NAME} stores an anonymous trainer id in this browser, plus the answers and scores attached to that id.
        There are no accounts and no third-party ads.
      </p>
      <p>
        The id is created on this device and sent with each request so the server can keep today&apos;s run, your
        streak, and your best day. Clearing site data creates a new id. Progress on the old id stays on the server,
        but this browser can no longer reach it.
      </p>
      <p>{DATA_CREDIT} Card images, when shown, are loaded from that catalog&apos;s public image host for identification.</p>
      <p>{DISCLAIMER}</p>
    </article>
  );
}

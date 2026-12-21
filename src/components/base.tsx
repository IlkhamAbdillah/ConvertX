import type { Children } from "@kitajs/html";

/**
 * Appended to the URLs of the CSS and the client script. The static files are cached for a day, so
 * without it a browser would keep running the old UI after an update. Changes on every start.
 */
const ASSET_VERSION = Date.now().toString(36);

export const BaseHtml = ({
  children,
  title = "ConvertX",
  page,
  data = {},
}: {
  children: Children;
  title?: string;
  /** Tells public/app.ts which page script to run. */
  page: "home" | "workspace" | "download";
  /** Extra data-* attributes of <body> for the page script. */
  data?: Record<string, string>;
}) => (
  <html lang="id">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <meta name="theme-color" content="#0b1121" />
      <title safe>{title}</title>
      <link rel="stylesheet" href={`/generated.css?v=${ASSET_VERSION}`} />
      <link rel="icon" type="image/svg+xml" href={`/favicon.svg?v=${ASSET_VERSION}`} />
      <link
        rel="apple-touch-icon"
        sizes="180x180"
        href={`/apple-touch-icon.png?v=${ASSET_VERSION}`}
      />
      <link rel="manifest" href={`/site.webmanifest`} />
    </head>
    <body
      class="min-h-dvh w-full text-neutral-200 antialiased"
      data-page={page}
      {...Object.fromEntries(Object.entries(data).map(([k, v]) => [`data-${k}`, v]))}
    >
      {children}
      <div
        id="toasts"
        class="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-sm flex-col gap-2"
        aria-live="polite"
      />
      <script src={`/app.js?v=${ASSET_VERSION}`} defer />
    </body>
  </html>
);

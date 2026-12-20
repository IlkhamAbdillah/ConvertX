import { version } from "../../package.json";

/**
 * Appended to the URLs of the CSS and the client script. The static files are cached for a day, so
 * without it a browser would keep running the old UI after an update. Changes on every start.
 */
export const ASSET_VERSION = Date.now().toString(36);

export const BaseHtml = ({
  children,
  title = "ConvertX",
}: {
  children: JSX.Element;
  title?: string;
}) => (
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1.0" />
      <title safe>{title}</title>
      <link rel="stylesheet" href={`/generated.css?v=${ASSET_VERSION}`} />
      <link rel="apple-touch-icon" sizes="180x180" href={`/apple-touch-icon.png`} />
      <link rel="icon" type="image/png" sizes="32x32" href={`/favicon-32x32.png`} />
      <link rel="icon" type="image/png" sizes="16x16" href={`/favicon-16x16.png`} />
      <link rel="manifest" href={`/site.webmanifest`} />
    </head>
    <body class={`flex min-h-screen w-full flex-col bg-neutral-900 text-neutral-200`}>
      {children}
      <footer class="w-full">
        <div class="p-4 text-center text-sm text-neutral-500">
          <span>Powered by </span>
          <a
            href="https://github.com/C4illin/ConvertX"
            class={`
              text-neutral-400
              hover:text-accent-500
            `}
          >
            ConvertX{" "}
          </a>
          <span safe>v{version || ""}</span>
        </div>
      </footer>
    </body>
  </html>
);

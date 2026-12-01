/** Shared <head> and script tags. All assets are local (CSP 'self'). */
export function Head({ title }: { title: string }) {
  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <meta name="theme-color" content="#2dbf6b" />
      <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />
      <link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png" />
      <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
      <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
      <link rel="manifest" href="/manifest.webmanifest" />
      <link rel="stylesheet" href="/vendor/tabler/tabler.min.css" />
      <link rel="stylesheet" href="/vendor/tabler-icons/tabler-icons.min.css" />
      <link rel="stylesheet" href="/css/site.css" />
      <title>{`${title} · BlockCert`}</title>
    </head>
  )
}

export function Scripts({ scripts }: { scripts: string[] }) {
  return (
    <>
      <script src="/vendor/tabler/tabler.min.js" defer></script>
      {scripts.map((src) => (
        <script type="module" src={src}></script>
      ))}
    </>
  )
}

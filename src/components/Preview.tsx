/**
 * Preview — sandboxed iframe that renders the built output.
 * Uses srcDoc to inject bundled code into a blank HTML document.
 */

interface PreviewProps {
  code: string | null
}

export function Preview({ code }: PreviewProps) {
  if (!code) {
    return (
      <div style={{
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#ffffff',
        color: '#999',
        fontFamily: 'sans-serif',
        fontSize: 14,
        flexDirection: 'column',
        gap: 8,
      }}>
        <span style={{ fontSize: 32 }}>👁️</span>
        <span>Click <strong>Run</strong> to see the preview</span>
      </div>
    )
  }

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, sans-serif; padding: 16px; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script type="module">
${code}
  </script>
</body>
</html>`

  return (
    <iframe
      srcDoc={html}
      sandbox="allow-scripts allow-same-origin"
      style={{
        width: '100%',
        height: '100%',
        border: 'none',
        background: '#ffffff',
      }}
      title="Preview"
    />
  )
}

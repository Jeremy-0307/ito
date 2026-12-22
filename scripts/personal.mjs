// Serve a snapshot of the compiled UI. Development changes and subsequent builds
// do not reach a running personal session until it is deliberately restarted.
import { cp, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { preview } from 'vite'

const snapshot = await mkdtemp(join(tmpdir(), 'ito-'))
const cleanup = () => rm(snapshot, { recursive: true, force: true })
try {
  await cp('dist', join(snapshot, 'dist'), { recursive: true })
  const server = await preview({
    root: snapshot,
    configFile: false,
    envDir: false,
    preview: {
      host: '127.0.0.1',
      port: 4197,
      strictPort: true,
      cors: false,
      headers: {
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'self'; img-src 'self' data: https://i.ytimg.com https://pbs.twimg.com https://*.cdninstagram.com https://*.fbcdn.net https://*.cdn.whatsapp.net; frame-src https://www.youtube-nocookie.com https://www.instagram.com https://platform.twitter.com; connect-src 'none'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; form-action 'none'; object-src 'none'; base-uri 'none'",
      },
    },
  })
  server.printUrls()
  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.once(signal, async () => {
      await server.close()
      await cleanup()
    })
  }
} catch (error) {
  await cleanup()
  if (error.code === 'ENOENT')
    console.error('Run npm run build before starting the personal preview.')
  else console.error(error.message)
  process.exitCode = 1
}

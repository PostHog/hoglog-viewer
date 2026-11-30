import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
    const origin = new URL(loadEnv(mode, '.', 'HOGLOG_').HOGLOG_PUBLIC_ORIGIN || 'https://hoglog-viewer.hosthog.dev').origin
    const localPostHog = 'http://localhost:8010'
    return {
        // Relative asset paths so the build works from any host path.
        base: './',
        define: {
            'import.meta.env.HOGLOG_LOCAL_POSTHOG': JSON.stringify(localPostHog),
            'import.meta.env.HOGLOG_PUBLIC_ORIGIN': JSON.stringify(origin),
        },
        plugins: [
            react(),
            {
                name: 'hoglog-oauth-metadata',
                generateBundle() {
                    this.emitFile({
                        type: 'asset',
                        fileName: 'oauth-client.json',
                        source: JSON.stringify({
                            client_id: origin + '/oauth-client.json',
                            client_name: 'Hoglog viewer',
                            redirect_uris: [origin + '/'],
                            token_endpoint_auth_method: 'none',
                            'com.posthog': { scopes: ['inbox:write'] },
                        }),
                    })
                },
            },
        ],
        // A loopback client can't publish OAuth metadata, so register it with the same local PostHog instance.
        server: {
            proxy: { '^/__oauth/register$': { target: localPostHog, changeOrigin: true, rewrite: () => '/oauth/register/' } },
        },
    }
})

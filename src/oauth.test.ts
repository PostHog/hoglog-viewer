import { afterEach, expect, it, vi } from 'vitest'
import { connectProject } from './oauth'

afterEach(() => vi.unstubAllGlobals())

it('exchanges only the code that matches this popup and keeps only the project access token', async () => {
    const callback = new BroadcastChannel('hoglog:oauth')
    const popup = {
        close: vi.fn(),
        location: {
            replace(url: URL) {
                const state = url.searchParams.get('state')
                callback.postMessage({ state: 'different-flow', code: 'unrelated' })
                callback.postMessage({ state, code: 'approved', issuer: 'http://localhost:8010' })
            },
        },
    }
    vi.stubGlobal('window', { isSecureContext: true, open: () => popup })
    vi.stubGlobal('location', { origin: 'http://localhost:5173' })
    vi.stubGlobal('localStorage', { getItem: () => 'public-client' })
    const fetch = vi.fn().mockResolvedValue(
        Response.json({
            access_token: 'access',
            refresh_token: 'refresh',
            scope: 'inbox:write',
            scoped_teams: [42],
            expires_in: 3600,
        })
    )
    vi.stubGlobal('fetch', fetch)
    try {
        const destination = { name: 'Local', origin: 'http://localhost:8010' } as const
        const connection = await connectProject(destination, AbortSignal.timeout(2000))
        expect(connection).toEqual({ destination, projectId: 42, token: 'access', expiresAt: expect.any(Number) })
        expect(fetch).toHaveBeenCalledTimes(1)
        const [url, request] = fetch.mock.calls[0]
        expect(url).toBe('http://localhost:8010/oauth/token/')
        expect(request.body.get('code')).toBe('approved')
        expect(request.body.has('client_secret')).toBe(false)
        expect(popup.close).toHaveBeenCalled()
    } finally {
        callback.close()
    }
})

import { readResponse, type Connection, type Destination } from './inbox'

const CHANNEL = 'hoglog:oauth'

function base64url(bytes: Uint8Array): string {
    return btoa(String.fromCharCode(...bytes))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '')
}

async function clientId(destination: Destination, redirectUri: string, signal: AbortSignal): Promise<string> {
    if (destination.name !== 'Local') return location.origin + '/oauth-client.json'
    const key = `hoglog:public-client:${destination.origin}:${redirectUri}`
    const existing = localStorage.getItem(key)
    if (existing) return existing
    const response = await fetch('/__oauth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'omit',
        body: JSON.stringify({ client_name: 'Hoglog viewer (local)', redirect_uris: [redirectUri], token_endpoint_auth_method: 'none', scope: 'inbox:write' }),
        signal,
    })
    const data = await readResponse(response)
    if (typeof data?.client_id !== 'string' || !data.client_id) throw new Error('PostHog did not register the local OAuth client.')
    localStorage.setItem(key, data.client_id)
    return data.client_id
}

export function completeOAuthCallback(): boolean {
    const params = new URLSearchParams(location.search)
    if (!params.has('state') || (!params.has('code') && !params.has('error'))) return false
    history.replaceState(null, '', location.pathname)
    const channel = new BroadcastChannel(CHANNEL)
    channel.postMessage({ state: params.get('state'), code: params.get('code'), error: params.get('error'), issuer: params.get('iss') })
    channel.close()
    document.body.textContent = 'Return to the Hoglog viewer tab to continue.'
    window.close()
    return true
}

export async function connectProject(destination: Destination, cancel: AbortSignal): Promise<Connection> {
    if (!window.isSecureContext) throw new Error('Open Hoglog over HTTPS or localhost to connect to PostHog.')
    // Open on the click, before PKCE hashing or registration can consume the browser's user activation.
    const popup = window.open('about:blank', '_blank', 'popup,width=580,height=740')
    if (!popup) throw new Error('Allow the PostHog sign-in popup, then connect again.')
    popup.opener = null
    const channel = new BroadcastChannel(CHANNEL)
    const signal = AbortSignal.any([cancel, AbortSignal.timeout(300_000)])
    const host = destination.origin
    try {
        const state = crypto.randomUUID()
        const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
        const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))
        const redirectUri = location.origin + '/'
        const id = await clientId(destination, redirectUri, signal)
        const authorize = new URL('/oauth/authorize/', host)
        authorize.search = new URLSearchParams({
            client_id: id,
            redirect_uri: redirectUri,
            scope: 'inbox:write',
            required_access_level: 'project',
            response_type: 'code',
            state,
            code_challenge: challenge,
            code_challenge_method: 'S256',
        }).toString()
        const code = await new Promise<string>((resolve, reject) => {
            signal.throwIfAborted()
            signal.addEventListener('abort', () => reject(signal.reason), { once: true })
            channel.onmessage = ({ data }) => {
                if (data?.state !== state) return
                if (data.issuer && data.issuer !== host) return reject(new Error('The callback came from a different PostHog instance.'))
                if (data.error || typeof data.code !== 'string' || !data.code) return reject(new Error('PostHog authorization was declined.'))
                resolve(data.code)
            }
            popup.location.replace(authorize)
        })
        const response = await fetch(host + '/oauth/token/', {
            method: 'POST',
            credentials: 'omit',
            redirect: 'error',
            signal,
            body: new URLSearchParams({ grant_type: 'authorization_code', client_id: id, redirect_uri: redirectUri, code, code_verifier: verifier }),
        })
        const data = await readResponse(response)
        if (
            typeof data?.access_token !== 'string' ||
            !data.access_token ||
            typeof data.scope !== 'string' ||
            !data.scope.split(' ').includes('inbox:write') ||
            !Array.isArray(data.scoped_teams) ||
            data.scoped_teams.length !== 1 ||
            !Number.isSafeInteger(data.scoped_teams[0]) ||
            data.scoped_teams[0] <= 0 ||
            !Number.isFinite(data.expires_in) ||
            data.expires_in <= 0
        ) {
            throw new Error('Connect one project and grant Inbox write access to file a report.')
        }
        return { destination, projectId: data.scoped_teams[0], token: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 }
    } finally {
        channel.close()
        popup.close()
    }
}

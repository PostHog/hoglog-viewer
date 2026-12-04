const REGIONS = { US: 'https://us.posthog.com', EU: 'https://eu.posthog.com' } as const
export type Region = keyof typeof REGIONS

export function posthogDestination(region: Region, development = import.meta.env.DEV, viewerOrigin = location.origin) {
    if (development || ['localhost', '127.0.0.1', '[::1]'].includes(new URL(viewerOrigin).hostname)) {
        return { name: 'Local', origin: import.meta.env.HOGLOG_LOCAL_POSTHOG as string } as const
    }
    if (viewerOrigin === import.meta.env.HOGLOG_PUBLIC_ORIGIN) return { name: region, origin: REGIONS[region] } as const
}

export type Destination = NonNullable<ReturnType<typeof posthogDestination>>

export interface Connection {
    destination: Destination
    projectId: number
    token: string
    expiresAt: number
}

export const PRIORITY_LABELS = { P0: 'Critical', P1: 'High', P2: 'Medium', P3: 'Low', P4: 'Minimal' } as const

export interface InboxReport {
    title: string
    summary: string
    actionability: 'immediately_actionable' | 'requires_human_input' | 'not_actionable'
    actionability_explanation: string
    priority?: keyof typeof PRIORITY_LABELS
    priority_explanation?: string
    tags?: string[]
    suggested_reviewers?: { github_login?: string; user_uuid?: string; reason: string }[]
    evidence: { source_id: string; description: string }[]
    idempotency_key: string
}

export class PostHogError extends Error {
    constructor(
        message: string,
        readonly status: number
    ) {
        super(message)
    }
}

export async function readResponse(response: Response) {
    const body = await response.json().catch(() => null)
    if (!response.ok) {
        const reason = body?.detail ?? body?.error_description ?? body?.error ?? (body && JSON.stringify(body))
        throw new PostHogError(typeof reason === 'string' ? reason : `PostHog returned HTTP ${response.status}.`, response.status)
    }
    return body
}

export async function findReviewerAccounts(connection: Connection, name: string, signal: AbortSignal) {
    const url = new URL(`/api/projects/${connection.projectId}/signals/reports/available_reviewers/`, connection.destination.origin)
    url.searchParams.set('query', name)
    const result = await readResponse(
        await fetch(url, {
            headers: { Authorization: `Bearer ${connection.token}` },
            credentials: 'omit',
            redirect: 'error',
            signal,
        })
    )
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('Invalid reviewer directory response.')
    return Object.entries(result).flatMap(([uuid, account]) =>
        account && typeof account === 'object' && 'email' in account && typeof account.email === 'string' && 'name' in account && typeof account.name === 'string'
            ? [{ uuid, email: account.email, name: account.name }]
            : []
    )
}

export async function fileReport(connection: Connection, report: InboxReport) {
    const host = connection.destination.origin
    const response = await fetch(`${host}/api/projects/${connection.projectId}/signals/reports/`, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(report),
        signal: AbortSignal.timeout(120_000),
    })
    const result = await readResponse(response)
    if (typeof result?.report_id !== 'string' || typeof result.emitted !== 'boolean') {
        throw new Error('PostHog did not confirm the report. Retry to check whether it was filed.')
    }
    return {
        url: `${host}/project/${connection.projectId}/inbox/reports/${encodeURIComponent(result.report_id)}`,
        replay: result.idempotent_replay === true,
        message: result.emitted ? (result.report_status === 'pending_input' ? 'Filed in Inbox · Needs input' : 'Filed in Inbox') : 'Report saved · Suppressed from Inbox',
        detail: typeof result.safety_explanation === 'string' && !result.emitted ? result.safety_explanation : '',
    }
}

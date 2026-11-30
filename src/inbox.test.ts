import { afterEach, expect, it, vi } from 'vitest'
import { fileReport, posthogDestination, type Connection, type InboxReport } from './inbox'

const project: Connection = { destination: { name: 'EU', origin: 'https://eu.posthog.com' }, projectId: 42, token: 'test-token', expiresAt: Infinity }
const draft: InboxReport = {
    title: 'Missing output',
    summary: 'The tool returned an empty result.',
    actionability: 'immediately_actionable',
    actionability_explanation: 'The result parser can be checked.',
    evidence: [{ source_id: 'turn-2', description: 'Result was empty.' }],
    idempotency_key: 'same-draft',
}

afterEach(() => vi.unstubAllGlobals())

it.each([
    [true, 'https://dev.example.com', 'http://localhost:8010'],
    [false, 'http://localhost:4173', 'http://localhost:8010'],
    [false, 'http://127.0.0.1:4173', 'http://localhost:8010'],
    [false, 'http://[::1]:4173', 'http://localhost:8010'],
    [false, 'https://hoglog-viewer.hosthog.dev', 'https://eu.posthog.com'],
    [false, 'https://branch-preview.hosthog.dev', undefined],
] as const)('routes development=%s on %s to %s', (development, viewerOrigin, expected) => {
    expect(posthogDestination('EU', development, viewerOrigin)?.origin).toBe(expected)
})

it('sends the reviewed report to the connected project and distinguishes suppression from delivery', async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ report_id: 'abc', emitted: false, report_status: 'suppressed', safety_explanation: 'Test reason.' }))
    vi.stubGlobal('fetch', fetch)
    const result = await fileReport(project, draft)
    expect(fetch).toHaveBeenCalledWith(
        'https://eu.posthog.com/api/projects/42/signals/reports/',
        expect.objectContaining({
            method: 'POST',
            credentials: 'omit',
            redirect: 'error',
            headers: { Authorization: 'Bearer test-token', 'Content-Type': 'application/json' },
            body: JSON.stringify(draft),
        })
    )
    expect(result).toMatchObject({ url: 'https://eu.posthog.com/project/42/inbox/reports/abc', message: expect.stringContaining('Suppressed'), detail: 'Test reason.' })
})

it('keeps a refusal distinct from a successful filing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ detail: 'Filing is disabled.' }, { status: 403 })))
    await expect(fileReport(project, draft)).rejects.toMatchObject({ status: 403, message: 'Filing is disabled.' })
})

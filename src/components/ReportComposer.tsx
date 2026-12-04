import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fileReport, posthogDestination, PostHogError, PRIORITY_LABELS, type Connection, type InboxReport, type Region } from '../inbox'
import { connectProject } from '../oauth'
import type { Session } from '../parse/types'

import { MAX_EVIDENCE_LENGTH, briefQuote, evidenceText, type EvidenceDraft, type SessionQuote } from '../reportEvidence'
import { reportAudience, type Audience } from '../reportTeams'
import { SelectionActions } from './SelectionActions'
import { ReportTeams } from './ReportTeams'

const MAX_EVIDENCE = 50

export function ReportComposer({ open, session, onOpen, onMinimize }: { open: boolean; session?: Session; onOpen: () => void; onMinimize: () => void }) {
    const [title, setTitle] = useState('')
    const [summary, setSummary] = useState('')
    const [actionability, setActionability] = useState<InboxReport['actionability']>('immediately_actionable')
    const [explanation, setExplanation] = useState('')
    const [priority, setPriority] = useState<keyof typeof PRIORITY_LABELS | ''>('')
    const [priorityReason, setPriorityReason] = useState('')
    const [evidence, setEvidence] = useState<EvidenceDraft[]>([])
    const [audience, setAudience] = useState<Audience>({ teams: [], reviewers: [] })
    const lastProject = useRef<string>(undefined)
    const [region, setRegion] = useState<Region>('US')
    const destination = posthogDestination(region)
    const [connection, setConnection] = useState<Connection>()
    const [connecting, setConnecting] = useState(false)
    const [sending, setSending] = useState(false)
    const [error, setError] = useState('')
    const [result, setResult] = useState<Awaited<ReturnType<typeof fileReport>>>()
    const draftId = useRef<string>(undefined)
    const evidenceNumber = useRef(0)
    const auth = useRef<AbortController>(undefined)
    const titleField = useRef<HTMLInputElement>(null)
    const evidenceList = useRef<HTMLDivElement>(null)

    useEffect(() => {
        if (open) titleField.current?.focus()
    }, [open, result])
    useEffect(() => () => auth.current?.abort(), [])

    function reset() {
        setTitle('')
        setSummary('')
        setExplanation('')
        setActionability('immediately_actionable')
        setPriority('')
        setPriorityReason('')
        setEvidence([])
        setAudience({ teams: [], reviewers: [] })
        draftId.current = undefined
        setResult(undefined)
        setError('')
    }

    function addEvidence(quote?: SessionQuote) {
        const id = String(++evidenceNumber.current)
        if (result) reset()
        setEvidence((items) => [...items, { id, finding: '', quote, fullQuote: false }])
        setError('')
        window.getSelection()?.removeAllRanges()
        onOpen()
        requestAnimationFrame(() => evidenceList.current?.querySelector<HTMLTextAreaElement>(`[id="evidence-${id}"]`)?.focus())
    }

    function updateEvidence(id: string, change: Partial<EvidenceDraft>) {
        setEvidence((items) => items.map((item) => (item.id === id ? { ...item, ...change } : item)))
    }

    async function connect() {
        if (!destination || auth.current) return
        const controller = new AbortController()
        auth.current = controller
        setConnecting(true)
        setError('')
        try {
            const connected = await connectProject(destination, controller.signal)
            const project = connected.destination.origin + '/' + connected.projectId
            if (lastProject.current && lastProject.current !== project && audience.reviewers.some((person) => person.user_uuid)) {
                setAudience((current) => ({ ...current, reviewers: current.reviewers.filter((person) => !person.user_uuid) }))
                setError('Project changed. Choose the PostHog reviewer accounts again for this project.')
            }
            lastProject.current = project
            setConnection(connected)
        } catch (caught) {
            if (!controller.signal.aborted) setError(caught instanceof Error ? caught.message : 'Could not connect to PostHog.')
        } finally {
            auth.current = undefined
            setConnecting(false)
        }
    }

    async function submit(event: FormEvent) {
        event.preventDefault()
        if (!connection || sending) return
        if (!title.trim() || !summary.trim() || !explanation.trim()) return setError('Fill in the title, summary, and reason for actionability.')
        if (priority && !priorityReason.trim()) return setError('Add a reason for the selected priority.')
        if (!evidence.length || evidence.some((item) => !item.finding.trim())) return setError('Describe what each observation shows and why it matters.')
        if (evidence.some((item) => evidenceText(item).length > MAX_EVIDENCE_LENGTH)) return setError('Shorten the evidence marked over 4,000 characters.')
        if (Date.now() >= connection.expiresAt) {
            setConnection(undefined)
            return setError('Your connection expired. Reconnect to send this draft.')
        }
        setSending(true)
        setError('')
        try {
            setResult(
                await fileReport(connection, {
                    title: title.trim(),
                    summary: summary.trim(),
                    actionability,
                    actionability_explanation: explanation.trim(),
                    ...(priority && { priority, priority_explanation: priorityReason.trim() }),
                    ...reportAudience(audience),
                    evidence: evidence.map((item) => ({ source_id: `${item.quote?.source ?? 'Observation'}/${item.id}`, description: evidenceText(item) })),
                    idempotency_key: (draftId.current ??= crypto.randomUUID()),
                })
            )
        } catch (caught) {
            if (caught instanceof PostHogError && caught.status === 401) {
                setConnection(undefined)
                setError('PostHog needs a new sign-in. Reconnect to send this draft.')
            } else {
                setError(caught instanceof Error ? caught.message : 'Could not file the report. Your draft is still here.')
            }
        } finally {
            setSending(false)
        }
    }

    const widget = session && !sending && (!open || !result) && <SelectionActions session={session} limitReached={!result && evidence.length >= MAX_EVIDENCE} onAttach={addEvidence} />
    if (!open) return widget
    const sheet = (
        <aside className="report-sheet" aria-labelledby="report-heading">
            <header className="report-head">
                <h2 id="report-heading">Inbox report</h2>
                <button className="button report-minimize" onClick={onMinimize} aria-label="Minimize report" title="Minimize report">
                    −
                </button>
            </header>
            {result ? (
                <div className="report-result" role="status">
                    <h3>{result.message}</h3>
                    {result.replay ? <p>PostHog returned the report from your earlier submission.</p> : <p>{title}</p>}
                    {result.detail && <p>{result.detail}</p>}
                    <a href={result.url} target="_blank" rel="noreferrer">
                        Open report in PostHog ↗
                    </a>
                    <button type="button" className="button" onClick={reset}>
                        Start another report
                    </button>
                </div>
            ) : (
                <>
                    <form id="inbox-report" className="report-fields" onSubmit={submit}>
                        <fieldset disabled={sending}>
                            <label>
                                Title
                                <input ref={titleField} required maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What did you find?" />
                            </label>
                            <label>
                                Summary
                                <textarea required rows={3} maxLength={20000} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="Describe what happened and why it matters." />
                            </label>
                            <div className="report-evidence" ref={evidenceList}>
                                <div className="report-evidence-head">
                                    <strong>Evidence{evidence.length > 0 && ` (${evidence.length})`}</strong>
                                    <button type="button" className="link-button" disabled={evidence.length >= MAX_EVIDENCE} onClick={() => addEvidence()}>
                                        + Write evidence
                                    </button>
                                </div>
                                <p className="muted small">{session ? 'Highlight a passage and choose Attach evidence.' : 'Open a session log to attach an excerpt.'}</p>
                                {evidence.map((item, index) => (
                                    <div className="report-excerpt" key={item.id}>
                                        <div>
                                            <label htmlFor={`evidence-${item.id}`}>Finding {index + 1}</label>
                                            <button
                                                type="button"
                                                className="link-button"
                                                aria-label={`Remove evidence ${index + 1}`}
                                                onClick={() => setEvidence(evidence.filter((entry) => entry.id !== item.id))}
                                            >
                                                Remove
                                            </button>
                                        </div>
                                        <textarea
                                            id={`evidence-${item.id}`}
                                            required
                                            rows={2}
                                            maxLength={MAX_EVIDENCE_LENGTH}
                                            value={item.finding}
                                            placeholder="What happened, and why does it matter?"
                                            onChange={(event) => updateEvidence(item.id, { finding: event.target.value })}
                                        />
                                        {item.quote && (
                                            <details className="evidence-quote">
                                                <summary>{item.quote.source}</summary>
                                                <label>
                                                    Selected excerpt
                                                    <textarea
                                                        rows={3}
                                                        value={item.quote.text}
                                                        onChange={(event) => updateEvidence(item.id, { quote: { source: item.quote!.source, text: event.target.value } })}
                                                    />
                                                </label>
                                                {item.quote.text.trim().length > 280 && (
                                                    <label className="reviewer-choice">
                                                        <input type="checkbox" checked={item.fullQuote} onChange={(event) => updateEvidence(item.id, { fullQuote: event.target.checked })} />
                                                        Include full excerpt
                                                    </label>
                                                )}
                                                {item.quote.prompt && (
                                                    <label className="reviewer-choice">
                                                        <input type="checkbox" checked={!!item.includePrompt} onChange={(e) => updateEvidence(item.id, { includePrompt: e.target.checked })} />
                                                        <span>
                                                            Include user request<small className="prompt-preview">{item.quote.prompt}</small>
                                                        </span>
                                                    </label>
                                                )}
                                            </details>
                                        )}
                                        {item.quote && <blockquote>{item.fullQuote ? item.quote.text : briefQuote(item.quote.text)}</blockquote>}
                                        {evidenceText(item).length > MAX_EVIDENCE_LENGTH && <small className="text-error">Over 4,000 characters. Shorten the finding or excerpt.</small>}
                                    </div>
                                ))}
                            </div>
                            <label>
                                Actionability
                                <select value={actionability} onChange={(e) => setActionability(e.target.value as InboxReport['actionability'])}>
                                    <option value="immediately_actionable">Immediately actionable</option>
                                    <option value="requires_human_input">Requires human input</option>
                                    <option value="not_actionable">Not actionable</option>
                                </select>
                            </label>
                            <label>
                                Reason for actionability
                                <textarea required rows={2} value={explanation} onChange={(e) => setExplanation(e.target.value)} placeholder="What can someone do next, or what is blocking them?" />
                            </label>
                            <ReportTeams audience={audience} onChange={setAudience} connection={connection} />
                            <label>
                                Priority
                                <select value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}>
                                    <option value="">No priority</option>
                                    {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
                                        <option key={value} value={value}>
                                            {value} · {label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            {priority && (
                                <label>
                                    Reason for priority
                                    <textarea
                                        required
                                        rows={2}
                                        value={priorityReason}
                                        onChange={(e) => setPriorityReason(e.target.value)}
                                        placeholder="Who is affected, and how urgently do they need a fix?"
                                    />
                                </label>
                            )}
                        </fieldset>
                    </form>
                    <footer className="report-footer">
                        {error && (
                            <p role="alert" className="report-error">
                                {error}
                            </p>
                        )}
                        {connection ? (
                            <>
                                <div className="report-destination">
                                    <span>
                                        {connection.destination.name} · Project {connection.projectId}
                                    </span>
                                    <button
                                        type="button"
                                        className="link-button"
                                        disabled={sending}
                                        onClick={() => {
                                            setConnection(undefined)
                                            setError('')
                                        }}
                                    >
                                        Change project
                                    </button>
                                </div>
                                <button form="inbox-report" type="submit" className="button report-primary" disabled={sending}>
                                    {sending ? 'Filing report…' : 'Create Inbox report'}
                                </button>
                            </>
                        ) : !destination ? (
                            <small className="muted">To file this draft, open Hoglog locally or on the production site.</small>
                        ) : (
                            <>
                                <small className="muted">Connect a project to send this report and its evidence.</small>
                                <div className="report-connect">
                                    {destination.name === 'Local' ? (
                                        <span className="muted small">{new URL(destination.origin).host}</span>
                                    ) : (
                                        <select aria-label="PostHog region" value={region} disabled={connecting} onChange={(e) => setRegion(e.target.value as Region)}>
                                            <option value="US">US Cloud</option>
                                            <option value="EU">EU Cloud</option>
                                        </select>
                                    )}
                                    {connecting ? (
                                        <button type="button" className="button" onClick={() => auth.current?.abort()}>
                                            Cancel sign-in
                                        </button>
                                    ) : (
                                        <button type="button" className="button report-primary" onClick={connect}>
                                            Connect to PostHog
                                        </button>
                                    )}
                                </div>
                            </>
                        )}
                    </footer>
                </>
            )}
        </aside>
    )
    return (
        <>
            {widget}
            {sheet}
        </>
    )
}

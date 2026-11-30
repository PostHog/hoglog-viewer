import { useEffect, useRef, useState, type FormEvent } from 'react'
import { fileReport, posthogDestination, PostHogError, type Connection, type InboxReport, type Region } from '../inbox'
import { connectProject } from '../oauth'
import type { Session } from '../parse/types'

const MAX_EXCERPT = 4000
const MAX_EVIDENCE = 50

interface Excerpt {
    label: string
    text: string
}

function selectedExcerpt(): Excerpt | undefined {
    const selection = window.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed) return
    const range = selection.getRangeAt(0)
    const turnOf = (node: Node) => (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>('.thread [data-report-source]')
    const start = turnOf(range.startContainer)?.dataset.reportSource
    const end = turnOf(range.endContainer)?.dataset.reportSource
    if (!start || !end) return
    const text = selection.toString()
    if (text.trim()) return { text, label: start === end ? start : `${start} – ${end}` }
}

export function ReportComposer({ open, session, onMinimize }: { open: boolean; session?: Session; onMinimize: () => void }) {
    const [title, setTitle] = useState('')
    const [summary, setSummary] = useState('')
    const [actionability, setActionability] = useState<InboxReport['actionability']>('immediately_actionable')
    const [explanation, setExplanation] = useState('')
    const [evidence, setEvidence] = useState<(Excerpt & { id: string })[]>([])
    const [selection, setSelection] = useState<Excerpt>()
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
    const attachButton = useRef<HTMLButtonElement>(null)
    const titleField = useRef<HTMLInputElement>(null)
    const evidenceList = useRef<HTMLDivElement>(null)

    useEffect(() => {
        setSelection(undefined)
        if (!open || result) return
        const update = () => {
            const excerpt = selectedExcerpt()
            if (excerpt || document.activeElement !== attachButton.current) setSelection(excerpt)
        }
        document.addEventListener('selectionchange', update)
        return () => document.removeEventListener('selectionchange', update)
    }, [open, session, result])

    useEffect(() => {
        if (open) titleField.current?.focus()
    }, [open, result])
    useEffect(() => () => auth.current?.abort(), [])

    function reset() {
        setTitle('')
        setSummary('')
        setExplanation('')
        setActionability('immediately_actionable')
        setEvidence([])
        draftId.current = undefined
        setResult(undefined)
        setError('')
    }

    function addEvidence(excerpt: Excerpt) {
        const id = String(++evidenceNumber.current)
        setEvidence((items) => [...items, { ...excerpt, id }])
        setError('')
        setSelection(undefined)
        window.getSelection()?.removeAllRanges()
        requestAnimationFrame(() => evidenceList.current?.querySelector<HTMLTextAreaElement>(`[id="evidence-${id}"]`)?.focus())
    }

    async function connect() {
        if (!destination || auth.current) return
        const controller = new AbortController()
        auth.current = controller
        setConnecting(true)
        setError('')
        try {
            setConnection(await connectProject(destination, controller.signal))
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
        if (!evidence.length || evidence.some((item) => !item.text.trim())) return setError('Add an observation or attach an excerpt for each piece of evidence.')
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
                    evidence: evidence.map(({ id, label, text }) => ({ source_id: `${label}/${id}`, description: text })),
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

    if (!open) return null
    return (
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
                    {selection && (
                        <div className="report-selection">
                            <div>
                                <strong>{selection.label}</strong>
                                <span>{selection.text}</span>
                            </div>
                            <button
                                type="button"
                                ref={attachButton}
                                className="button"
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => addEvidence(selection)}
                                disabled={sending || selection.text.length > MAX_EXCERPT || evidence.length >= MAX_EVIDENCE}
                            >
                                Attach
                            </button>
                            {selection.text.length > MAX_EXCERPT && <small>Select up to 4,000 characters.</small>}
                            {evidence.length >= MAX_EVIDENCE && <small>Each report can include up to 50 observations.</small>}
                        </div>
                    )}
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
                                    <button type="button" className="link-button" disabled={evidence.length >= MAX_EVIDENCE} onClick={() => addEvidence({ label: 'Observation', text: '' })}>
                                        + Write evidence
                                    </button>
                                </div>
                                <p className="muted small">{session ? 'Select text in the conversation, then click Attach.' : 'Open a session log to attach an excerpt.'}</p>
                                {evidence.map((item, index) => (
                                    <div className="report-excerpt" key={item.id}>
                                        <div>
                                            <label htmlFor={`evidence-${item.id}`}>{item.label}</label>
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
                                            maxLength={MAX_EXCERPT}
                                            value={item.text}
                                            onChange={(event) => setEvidence(evidence.map((entry) => (entry.id === item.id ? { ...entry, text: event.target.value } : entry)))}
                                        />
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
}

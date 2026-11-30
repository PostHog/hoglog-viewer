import { useEffect, useRef, useState } from 'react'
import { truncate } from '../format'
import type { Session } from '../parse/types'
import type { SessionQuote } from '../reportEvidence'

function selectionInfo(format: string) {
    const selection = window.getSelection()
    if (!selection?.rangeCount || selection.isCollapsed) return
    const range = selection.getRangeAt(0)
    const element = (node: Node) => (node instanceof Element ? node : node.parentElement)
    const start = element(range.startContainer)
    const end = element(range.endContainer)
    const thread = start?.closest('.thread')
    const turn = (el?: Element | null) => el?.closest<HTMLElement>('[data-report-source]')?.dataset.reportSource
    const first = turn(start)
    const last = turn(end)
    if (!thread || !end || !thread.contains(end) || !first || !last) return
    const text = selection.toString().trim()
    if (!text) return
    const step = (el: Element | null) => el?.closest<HTMLElement>('[data-report-step]')?.dataset.reportStep
    const startStep = step(start)
    const endStep = step(end)
    const from = [first, startStep].filter(Boolean).join(' · ')
    const to = last !== first ? [last, endStep].filter(Boolean).join(' · ') : endStep !== startStep ? endStep : ''
    const turnPrompt = start?.closest('[data-report-source]')?.querySelector<HTMLElement>(':scope > .entry--prompt .markdown')
    const prompt = turnPrompt && !turnPrompt.contains(start) ? truncate(turnPrompt.innerText, 200) : undefined
    const agent = start?.closest('.subagent') ? 'Subagent' : undefined
    const source = [format, agent, from + (to ? ' → ' + to : '')].filter(Boolean).join(' · ')
    const bounds = thread.getBoundingClientRect()
    const visibleTop = Math.max(0, bounds.top, thread.querySelector('.toolbar')?.getBoundingClientRect().bottom ?? 0)
    const visibleBottom = Math.min(window.innerHeight, bounds.bottom)
    const anchor = Array.from(range.getClientRects()).find((r) => r.width > 0 && r.bottom > visibleTop && r.top < visibleBottom && r.right > bounds.left && r.left < bounds.right)
    if (!anchor) return
    const width = Math.min(210, bounds.width - 8, window.innerWidth - 8)
    const left = Math.max(bounds.left + 4, Math.min(anchor.left, bounds.right - width - 4))
    const top = anchor.top - 43 >= visibleTop ? anchor.top - 43 : Math.min(anchor.bottom + 5, visibleBottom - 38)
    return { text, source, prompt, top, left, width }
}

export function SelectionActions({ session, limitReached, onAttach }: { session: Session; limitReached: boolean; onAttach: (quote: SessionQuote) => void }) {
    const [selection, setSelection] = useState<ReturnType<typeof selectionInfo>>()
    const [copyError, setCopyError] = useState(false)
    const actions = useRef<HTMLDivElement>(null)
    const attach = useRef<HTMLButtonElement>(null)
    useEffect(() => {
        setSelection(undefined)
        let frame = 0
        const update = () => {
            cancelAnimationFrame(frame)
            frame = requestAnimationFrame(() => {
                const next = selectionInfo(session.format)
                if (next || !actions.current?.contains(document.activeElement)) setSelection(next)
                setCopyError(false)
            })
        }
        const onKey = (event: KeyboardEvent) => {
            if (event.altKey && event.key === 'Enter' && attach.current && !attach.current.disabled) {
                event.preventDefault()
                attach.current.click()
            }
            if (event.key === 'Escape' && actions.current) {
                window.getSelection()?.removeAllRanges()
                setSelection(undefined)
            }
        }
        update()
        document.addEventListener('selectionchange', update)
        document.addEventListener('scroll', update, true)
        window.addEventListener('resize', update)
        document.addEventListener('keydown', onKey)
        return () => {
            cancelAnimationFrame(frame)
            document.removeEventListener('selectionchange', update)
            document.removeEventListener('scroll', update, true)
            window.removeEventListener('resize', update)
            document.removeEventListener('keydown', onKey)
        }
    }, [session])
    if (!selection) return null
    return (
        <div
            className="selection-actions"
            ref={actions}
            role="group"
            aria-label="Selected text actions"
            style={{ top: selection.top, left: selection.left, width: selection.width }}
            onMouseDown={(e) => e.preventDefault()}
        >
            <button
                type="button"
                ref={attach}
                aria-keyshortcuts="Alt+Enter"
                disabled={limitReached}
                title={limitReached ? 'Each report can include up to 50 observations.' : 'Attach evidence (Alt+Enter)'}
                onClick={() => {
                    onAttach({ source: selection.source, text: selection.text, prompt: selection.prompt })
                    setSelection(undefined)
                }}
            >
                {limitReached ? 'Evidence limit reached' : 'Attach evidence'}
            </button>
            <button
                type="button"
                onClick={async () => {
                    try {
                        await navigator.clipboard.writeText(selection.text)
                        window.getSelection()?.removeAllRanges()
                        setSelection(undefined)
                    } catch {
                        setCopyError(true)
                    }
                }}
            >
                {copyError ? 'Use ⌘/Ctrl+C' : 'Copy'}
            </button>
        </div>
    )
}

export const MAX_EVIDENCE_LENGTH = 4000

export interface SessionQuote {
    source: string
    text: string
    prompt?: string
}

export interface EvidenceDraft {
    id: string
    finding: string
    quote?: SessionQuote
    fullQuote: boolean
    includePrompt?: boolean
}

export function briefQuote(text: string): string {
    const trimmed = text.trim()
    return trimmed.length <= 280 ? trimmed : trimmed.slice(0, 280).trimEnd() + '…'
}

export function evidenceText({ finding, quote, fullQuote, includePrompt }: EvidenceDraft): string {
    if (!quote) return finding.trim()
    const excerpt = fullQuote ? quote.text.trim() : briefQuote(quote.text)
    const quoted = excerpt
        .replace(/[\\`*[\]<>_]/g, '\\$&')
        .split(/\r?\n/)
        .map((line) => '> ' + line)
        .join('\n')
    return [finding.trim(), includePrompt && quote.prompt && 'User request: ' + quote.prompt, quote.source, excerpt && quoted].filter(Boolean).join('\n\n')
}

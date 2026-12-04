import { expect, it } from 'vitest'
import { evidenceText, type EvidenceDraft } from './reportEvidence'

const item: EvidenceDraft = {
    id: '1',
    finding: 'The failed build blocked the release.',
    quote: { source: 'Codex · Turn 3 · Bash (failed)', text: 'build: failed\n' + 'a'.repeat(300) + 'private tail', prompt: 'Original request' },
    fullQuote: false,
}

it('leads with the finding and attributes a bounded quote without copying the nearby prompt', () => {
    const text = evidenceText(item)
    expect(text).toMatch(/^The failed build blocked the release\.\n\nCodex · Turn 3 · Bash \(failed\)\n\n> build: failed\n> a+…$/)
    expect(text).not.toContain('Original request')
})

it('sends the full quote and user request only when included', () => {
    const text = evidenceText({ ...item, fullQuote: true, includePrompt: true })
    expect(text).toContain('User request: Original request')
    expect(text).toContain('private tail')
    expect(evidenceText({ ...item, quote: undefined })).toBe(item.finding)
})

import { useEffect, useRef, useState } from 'react'
import { findReviewerAccounts, type Connection } from '../inbox'
import { SMALL_TEAMS, removeTeam, type Audience, type Reviewer, type TeamMember } from '../reportTeams'

function MemberChoice({ member, connection, reviewer, full, onChange }: { member: TeamMember; connection?: Connection; reviewer?: Reviewer; full: boolean; onChange: (value?: Reviewer) => void }) {
    const [accounts, setAccounts] = useState<Awaited<ReturnType<typeof findReviewerAccounts>>>()
    const [loading, setLoading] = useState(false)
    const [error, setError] = useState('')
    const lookup = useRef<AbortController>(undefined)
    useEffect(() => () => lookup.current?.abort(), [])

    async function find() {
        if (!connection) return
        const controller = new AbortController()
        lookup.current = controller
        setLoading(true)
        setError('')
        try {
            setAccounts(await findReviewerAccounts(connection, member.name, AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])))
        } catch {
            if (!controller.signal.aborted) setError('Lookup failed. Try again.')
        } finally {
            if (!controller.signal.aborted) setLoading(false)
        }
    }
    if (member.login || reviewer)
        return (
            <label className="reviewer-choice">
                <input
                    type="checkbox"
                    checked={!!reviewer}
                    disabled={!reviewer && full}
                    onChange={(e) => onChange(e.target.checked ? { memberId: member.id, github_login: member.login } : undefined)}
                />
                <span>
                    {member.name}
                    {member.login && <small> @{member.login}</small>}
                </span>
            </label>
        )
    return (
        <div className="reviewer-lookup">
            <span>{member.name}</span>
            {!connection ? (
                <small>Connect to find account</small>
            ) : accounts ? (
                accounts.length ? (
                    <select aria-label={'PostHog account for ' + member.name} value="" disabled={full} onChange={(e) => onChange({ memberId: member.id, user_uuid: e.target.value })}>
                        <option value="">Choose account</option>
                        {accounts.map((a) => (
                            <option key={a.uuid} value={a.uuid}>
                                {a.name} · {a.email}
                            </option>
                        ))}
                    </select>
                ) : (
                    <small>No matching account</small>
                )
            ) : (
                <button type="button" className="link-button" disabled={loading || full} onClick={find}>
                    {loading ? 'Searching…' : 'Find account'}
                </button>
            )}
            {error && <small role="alert">{error}</small>}
        </div>
    )
}

export function ReportTeams({ audience, onChange, connection }: { audience: Audience; onChange: (a: Audience) => void; connection?: Connection }) {
    const { teams, reviewers } = audience
    return (
        <section className="report-teams" aria-label="Teams and reviewers">
            <label htmlFor="report-teams">Tag a small team</label>
            <select id="report-teams" value="" disabled={teams.length >= 10} onChange={(e) => onChange({ ...audience, teams: [...teams, e.target.value] })}>
                <option value="">{teams.length >= 10 ? '10 teams selected' : 'Choose a PostHog team…'}</option>
                {SMALL_TEAMS.filter((team) => !teams.includes(team.slug)).map((team) => (
                    <option key={team.slug} value={team.slug}>
                        {team.name}
                    </option>
                ))}
            </select>
            {teams.length > 0 && <small className="muted">Team tags appear in Inbox filters. Choose up to 10 reviewers. GitHub usernames route to linked PostHog accounts.</small>}
            {SMALL_TEAMS.filter((team) => teams.includes(team.slug)).map((team) => (
                <div className="report-team" key={team.slug}>
                    <div className="report-evidence-head">
                        <strong>{team.name}</strong>
                        <button type="button" className="link-button" aria-label={'Remove team ' + team.name} onClick={() => onChange(removeTeam(audience, team.slug))}>
                            Remove
                        </button>
                    </div>
                    {team.members.length === 0 && <small>No members listed.</small>}
                    {team.members.map((member) => (
                        <MemberChoice
                            key={member.id + '/' + (connection?.destination.origin ?? '') + '/' + (connection?.projectId ?? '')}
                            member={member}
                            connection={connection}
                            reviewer={reviewers.find((r) => r.memberId === member.id)}
                            full={reviewers.length >= 10}
                            onChange={(r) => {
                                const remaining = reviewers.filter((existing) => existing.memberId !== member.id)
                                onChange({ ...audience, reviewers: r ? [...remaining, r] : remaining })
                            }}
                        />
                    ))}
                </div>
            ))}
        </section>
    )
}

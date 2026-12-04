import teams from './small-teams.json'
import type { InboxReport } from './inbox'

export const SMALL_TEAMS = teams
export interface TeamMember {
    id: number
    name: string
    login?: string
}
export interface Reviewer {
    memberId: number
    github_login?: string
    user_uuid?: string
}
export interface Audience {
    teams: string[]
    reviewers: Reviewer[]
}

export function removeTeam(audience: Audience, slug: string): Audience {
    const remaining = audience.teams.filter((team) => team !== slug)
    const members = new Set(SMALL_TEAMS.filter((team) => remaining.includes(team.slug)).flatMap((team) => team.members.map((member) => member.id)))
    return { teams: remaining, reviewers: audience.reviewers.filter((person) => members.has(person.memberId)) }
}

export function reportAudience(audience: Audience): Pick<InboxReport, 'tags' | 'suggested_reviewers'> {
    const selected = SMALL_TEAMS.filter((team) => audience.teams.includes(team.slug))
    const reviewers = audience.reviewers.flatMap(({ memberId, ...identity }) => {
        const membership = selected.filter((team) => team.members.some((member) => member.id === memberId))
        return membership.length ? [{ ...identity, reason: 'Selected from ' + membership.map((team) => team.name).join(', ') + '.' }] : []
    })
    return {
        ...(selected.length && { tags: selected.map((team) => 'team-' + team.slug) }),
        ...(reviewers.length && { suggested_reviewers: reviewers }),
    }
}

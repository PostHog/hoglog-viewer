import { expect, it, vi } from 'vitest'
import { reportAudience, removeTeam, type Audience } from './reportTeams'

vi.mock('./small-teams.json', () => ({
    default: [
        {
            name: 'Build',
            slug: 'build',
            members: [
                { id: 1, name: 'A' },
                { id: 2, name: 'B' },
            ],
        },
        { name: 'Release', slug: 'release', members: [{ id: 1, name: 'A' }] },
    ],
}))

const audience: Audience = {
    teams: ['build', 'release'],
    reviewers: [
        { memberId: 1, github_login: 'a' },
        { memberId: 2, user_uuid: 'b' },
    ],
}

it('tags each team and routes overlapping members once, with their team names', () => {
    expect(reportAudience(audience)).toEqual({
        tags: ['team-build', 'team-release'],
        suggested_reviewers: [
            { github_login: 'a', reason: 'Selected from Build, Release.' },
            { user_uuid: 'b', reason: 'Selected from Build.' },
        ],
    })
})

it('removes reviewers when their last tagged team is removed', () => {
    const remaining = removeTeam(audience, 'build')
    expect(remaining.reviewers).toEqual([audience.reviewers[0]])
    expect(reportAudience(removeTeam(remaining, 'release'))).toEqual({})
    expect(reportAudience({ teams: ['build'], reviewers: [] })).toEqual({ tags: ['team-build'] })
})

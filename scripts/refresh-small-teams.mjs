import { writeFile } from 'node:fs/promises'

// This is the public directory used by posthog.com/small-teams.
const url = new URL('https://better-animal-d658c56969.strapiapp.com/api/teams')
url.search = new URLSearchParams({
    'fields[0]': 'name',
    'fields[1]': 'slug',
    'filters[crest][id][$notNull]': 'true',
    'filters[name][$ne]': 'Hedgehogs',
    'populate[profiles][fields][0]': 'firstName',
    'populate[profiles][fields][1]': 'lastName',
    'populate[profiles][fields][2]': 'github',
    'populate[profiles][filters][startDate][$lte]': new Date().toISOString().slice(0, 10),
    'pagination[pageSize]': '100',
    sort: 'name',
})
const teams = []
let page = 1
while (true) {
    url.searchParams.set('pagination[page]', String(page))
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`Team directory returned HTTP ${response.status}`)
    const { data, meta } = await response.json()
    for (const { attributes: team } of data) {
        if (!team.name || !/^[a-z0-9-]{1,45}$/.test(team.slug)) throw new Error('Invalid team name or slug')
        const members = team.profiles.data
            .map(({ id, attributes: p }) => {
                const name = [p.firstName, p.lastName].filter(Boolean).join(' ').trim()
                const login = p.github
                    ?.trim()
                    .match(/^(?:https?:\/\/(?:www\.)?github\.com\/|@?)([a-z\d-]{1,39})\/?$/i)?.[1]
                    ?.toLowerCase()
                if (!name || !Number.isSafeInteger(id)) throw new Error('Invalid directory member')
                return { id, name, ...(login && { login }) }
            })
            .sort((a, b) => a.name.localeCompare(b.name, 'en'))
        teams.push({ name: team.name, slug: team.slug, members })
    }
    if (page >= meta.pagination.pageCount) break
    page++
}
if (!teams.length) throw new Error('Empty team directory')
await writeFile(new URL('../src/small-teams.json', import.meta.url), '[\n' + teams.map((t) => '    ' + JSON.stringify(t)).join(',\n') + '\n]\n')
console.log(`Updated ${teams.length} small teams`)

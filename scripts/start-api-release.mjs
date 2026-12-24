const token = process.env.GH_TOKEN;
if (!token) {
    console.error('TENNISWORLD_API_RELEASE_TOKEN is missing from the production environment.');
    process.exit(1);
}

const response = await fetch(
    'https://api.github.com/repos/NicoMontoya/TennisWorldAPI/actions/workflows/release.yml/dispatches',
    {
        method: 'POST',
        headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'X-GitHub-Api-Version': '2022-11-28',
        },
        body: JSON.stringify({ ref: 'master', inputs: { attempt: '1' } }),
    },
);

if (response.status !== 204) {
    console.error(`Could not start the API release (${response.status}).`);
    process.exit(1);
}

console.log('Started the TennisWorldAPI release workflow on master.');

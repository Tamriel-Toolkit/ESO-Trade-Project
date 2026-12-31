# Dependencies and release checks

CI and production use Node.js 24. Development works on 22.12 or later. The scan importer uses Python 3.11.

- **npm:** install with `npm ci`. A missing or outdated `package-lock.json` fails.
- **Python:** list packages in `backend/data-pipeline/*.in`. The `.txt` files hold exact versions with hashes. Regenerate them there with `pip-compile --generate-hashes --strip-extras requirements.in` (and the same for `test-requirements.in`), then install with `pip install --require-hashes -r requirements.txt`.
- **GitHub Actions:** only GitHub's own actions are allowed, each pinned to a commit. Dependabot proposes updates to all three.

The **Dependency check** workflow runs when packages change, on every change to `main` and every Monday. It fails on high or critical npm advisories and on any Python advisory, and saves a CycloneDX list of what each part contains. Release workflows must call it and stop if it fails.

## When it fails

1. Update the package. If only a package further down needs the fix, use `overrides` in `package.json`.
2. If there is no fix, remove the package or stop using the affected part.
3. If neither is possible, open an issue with the advisory, why this project isn't exposed, an owner and a date to check again within 30 days. A critical advisory in something the running site uses always blocks a release.

GitHub secret scanning and push protection are on for this repository. If a secret is ever pushed, replace it first, then clean up.

Pull requests run on GitHub's temporary machines with a read-only token and no secrets. Never add a self-hosted runner or a `pull_request_target` workflow that runs a pull request's code.

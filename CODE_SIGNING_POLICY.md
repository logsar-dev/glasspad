# Code Signing Policy

> **Status (December 2026):** Windows releases are currently **not code-signed**.
> An application to the SignPath Foundation open-source programme was not
> approved. The build and review rules below still apply to every Windows
> release, and will apply to whichever signing service is used next.

This policy covers how Glass Notes release binaries for Windows are built,
reviewed and signed. Glass Notes is open source under the [MIT licence](LICENSE).

## Scope

Only one file is signed: the Windows NSIS installer published on
[GitHub Releases](https://github.com/logsar-dev/glasspad/releases):

- `Glass-Notes-<version>-x64-setup.exe`, and its identical version-less copy
  `Glass-Notes-Windows-setup.exe` (same bytes, used for the permanent download link)

macOS builds are signed separately with the project's Apple Developer ID and
are not covered by this policy.

## How release binaries are built

- Release binaries are built only by GitHub Actions on GitHub-hosted runners
  (`windows-latest`), using
  [`.github/workflows/release-windows.yml`](.github/workflows/release-windows.yml).
- Builds run only from tagged commits (`v<version>`) of this public repository,
  `logsar-dev/glasspad`. No binary built on a personal machine is ever submitted
  for signing.
- The workflow uploads the unsigned installer as a GitHub Actions artifact and
  submits that artifact to SignPath, so SignPath can verify which repository,
  commit and workflow run produced it.

## Roles

| Role                                           | Who                                                         |
| ---------------------------------------------- | ----------------------------------------------------------- |
| Author (commits to the repository)             | [Balogun Al-amin](https://github.com/Balogunalamin) (owner) |
| Reviewer (reviews every change before release) | Balogun Al-amin (owner)                                     |
| Approver (approves every signing request)      | Balogun Al-amin (owner)                                     |

Changes from other contributors are accepted only through pull requests that
the owner reviews before merging.

## Signing approval

- Every signing request is approved manually in SignPath by the approver.
  Nothing is signed automatically.
- The approver checks that the request comes from the release workflow for the
  expected tag before approving it.

## Account security

- Multi-factor authentication is required on the GitHub account that controls
  this repository and on the SignPath account used to approve signing requests.
- The SignPath API token is stored only as an encrypted GitHub Actions secret
  (`SIGNPATH_API_TOKEN`) and is never committed to the repository.

## Privacy

Glass Notes has no telemetry, analytics or crash reporting to any server. Notes,
settings and crash logs stay on your computer.

The app uses the network only to check for updates against this repository's
GitHub Releases (`https://github.com/logsar-dev/glasspad/releases`) and to
download an update when you choose to install it. Links you click in the app
(for example to the Releases page) open in your own web browser.

On Windows, if Microsoft's WebView2 Runtime is missing, the installer downloads
it from Microsoft during installation. The app itself does not.

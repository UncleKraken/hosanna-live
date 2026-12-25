# Releasing Hosanna Live

Everything here is free: GitHub Actions builds the apps, GitHub Releases hosts the downloads, GitHub Pages hosts the website, and the SignPath Foundation signs the Windows apps for open-source projects at no cost. The Mac app stays unsigned (Apple charges US$99 a year); Mac users approve it once, as the website explains.

Some steps can only be done by the repository owner on github.com. They are marked **(owner)**.

## 1. One-time setup

1. **(owner) Put the code on `main`.** Merge the release pull request. The website and the links in the apps point at `main`.
2. **(owner) Turn on the website.** Repository **Settings › Pages › Build and deployment › Source: GitHub Actions**. Then **Actions › Website › Run workflow** (after that it publishes by itself whenever `site/` changes on `main`). The site appears at <https://unclekraken.github.io/hosanna-live/>.
3. **(owner) Fill in the repository's About box** (the gear next to *About* on the repository's front page):
   - Description: `Free, open-source church presentation software. Run it on one computer, control it from any phone or tablet. English and Albanian.`
   - Website: `https://unclekraken.github.io/hosanna-live/` (tick *Use your GitHub Pages website*)
   - Topics: `church` `worship` `presentation` `lyrics` `bible` `projector` `propresenter-alternative` `easyworship-alternative` `obs` `electron` `albanian` `open-source`
4. **(owner) Turn on two-factor authentication** on your GitHub account (**Settings › Password and authentication**), if it is not on already. SignPath requires it.

## 2. Make a release

1. Optional: write the release text in `docs/release-notes/v<version>.md` (see [`v0.4.0.md`](release-notes/v0.4.0.md)). The download table and links are added automatically.
2. Create the tag, either way:
   - **On github.com:** **Releases › Draft a new release › Choose a tag**, type `v0.4.0`, pick *Create new tag on publish*, target `main`, and click **Publish release**.
   - **With git:** `git tag v0.4.0 && git push origin v0.4.0`
3. **Actions › Build desktop apps** builds the Windows installer, the Windows portable app and the Mac `.dmg` (about 15 to 20 minutes) and attaches them, with `SHA256SUMS.txt` and the update files, to the Release. The website's download buttons pick up the new files by themselves.

Tags with a dash (`v0.5.0-beta.1`) become pre-releases: installed apps list them only for people who turn on **Settings › Updates › Show test versions** (or already run one), and the website keeps offering the newest full release.

Do not delete `latest.yml`, `latest-mac.yml`, the `.blockmap` files or the Mac `.zip` from a release: installed copies use them to update, and also to go back to that version. For the same reason, do not delete old releases that churches may still want.

## 3. Free Windows code signing with SignPath Foundation

Without signing, Windows shows *"Windows protected your PC"* once (More info › Run anyway). Signing removes it, and SmartScreen trusts the app more as people download it. The release workflow is already wired for SignPath; it switches on as soon as the secret and variable below exist.

SignPath Foundation only signs software that is **already released** in the form to be signed, so make the first (unsigned) release first.

1. **(owner) Apply** at <https://signpath.org/apply>. Useful answers:
   - Project: Hosanna Live, <https://github.com/UncleKraken/hosanna-live>, licence GPL-3.0
   - Download page: <https://unclekraken.github.io/hosanna-live/>
   - Code signing policy: <https://unclekraken.github.io/hosanna-live/code-signing.html> (already written to their rules: the SignPath sentence, team roles and privacy policy)
   - Build system: GitHub Actions, workflow `.github/workflows/release.yml`
   - What is signed: `Hosanna Live.exe`, `Hosanna-Live-Setup-<version>.exe`, `Hosanna-Live-Portable-<version>.exe`
2. **(owner) When accepted**, SignPath invites you to their web app. Turn on multi-factor authentication there too. Then, in your SignPath organization:
   - **Project:** use the slug `hosanna-live` (if it is different, see step 4). Link the GitHub repository as the *trusted build system* if SignPath has not done it.
   - **Artifact configurations:** add two, and paste the files from this repository:
     - slug `win-app` ← [`.signpath/artifact-configurations/win-app.xml`](../.signpath/artifact-configurations/win-app.xml)
     - slug `win-installers` ← [`.signpath/artifact-configurations/win-installers.xml`](../.signpath/artifact-configurations/win-installers.xml)
   - **Signing policy:** `release-signing` (SignPath Foundation creates it). Make yourself the **approver**.
   - **API token:** create a CI user (or use your own) with the **submitter** role on that policy, and copy its API token.
   - Copy your **organization ID** (organization settings; it looks like `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`).
3. **(owner) Add them to GitHub:** repository **Settings › Secrets and variables › Actions**:
   - *Secrets* tab › **New repository secret**: `SIGNPATH_API_TOKEN` = the API token.
   - *Variables* tab › **New repository variable**: `SIGNPATH_ORGANIZATION_ID` = the organization ID.
4. Only if SignPath gave the project or policy a different slug: add variables `SIGNPATH_PROJECT_SLUG` and/or `SIGNPATH_POLICY_SLUG`.
5. **Next release:** the Windows build pauses twice and SignPath emails you. Open each request on signpath.io and click **Approve** (first the program, a few minutes later the installers). Each one waits up to an hour.

How the signed build works: GitHub Actions builds the app folder, SignPath signs `Hosanna Live.exe`, the installer and portable app are built around the signed program, SignPath signs those, and `apps/desktop/scripts/refresh-update-info.cjs` recomputes `latest.yml` and the `.blockmap` so automatic updates accept the signed installer. Test builds (pull requests, *Run workflow*) follow the same path, unsigned.

Once signing works, remove the "Windows signing is being set up" note from `site/code-signing.html`, and the Windows warning steps from the website and README.

## 4. Mac

The Mac app is ad-hoc signed, which Apple Silicon needs to run it, but not signed by Apple. People open it once through **System Settings › Privacy & Security › Open Anyway** (or right-click › Open on macOS 14 and older), as the website and README explain. Mac copies cannot replace themselves, so the app tells people when a new version is out and opens the download page.

If the project ever gets an Apple Developer account, add the secrets listed in the README under *Code signing* and the next release is signed, notarized and updates itself, with no code change.

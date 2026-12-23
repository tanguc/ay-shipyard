# Approving the apps in Privacy & Security

Nothing in AyStack is notarized; the binaries, dylibs and ay-bar are ad-hoc signed. The installer never removes a quarantine flag and never works around Gatekeeper: macOS decides whether to ask, and you approve.

In practice it rarely asks. A file downloaded with `curl` carries no quarantine flag, so Gatekeeper has nothing to check and ay-bar, the gateway and the plugins start without a prompt. That's expected, not a bypass. A flag only comes along when an archive holds one itself; the installer then lists the files and leaves the flag in place.

When macOS does ask:

- **ay-bar**: open it once (`open /Applications/ay-bar.app`). If macOS says it could not verify ay-bar, click Done, open System Settings > Privacy & Security, scroll to Security, click "Open Anyway" next to ay-bar and confirm with your password or Touch ID. Since macOS 15 this is the only way; Control-click > Open no longer skips the check.
- **A binary or plugin** (ay-gateway, ay, archive-*, a `.dylib`): run it once, or let the gateway try to load it. If it's blocked, the same page shows "Allow Anyway" for it. `install.sh doctor` reports a binary or plugin that still carries an unapproved flag as a failure, and an app as a warning.

Other prompts to expect: **Local Network**, the first time `archive-send` reaches the logbook receiver on your network (allow it, or it can't send; System Settings > Privacy & Security > Local Network changes it later), and **Keychain access** when ay-bar reads a stored login (choose Always Allow, or it asks at every start).

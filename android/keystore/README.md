# The debug signing identity

`debug.keystore` is the key every build of this app is signed with, and it is checked in on purpose.

Android refuses to install an APK over another with the same `applicationId` and a different signing
certificate (`INSTALL_FAILED_UPDATE_INCOMPATIBLE`). A fresh debug keystore per build machine therefore means
every CI build refuses to install over the last one, and the only way forward is an uninstall, which deletes the
app's private storage, where the whole book lives. One shared key is what makes a new build an update instead.

It is a **debug** identity only: alias `androiddebugkey`, the standard debug passwords, 2048-bit RSA, valid to
2056. It signs nothing that is published to a store, and it carries no trust. A release build must use
`android/app/release.keystore` (gitignored) or a Play-managed key, never this file.

The workflows copy it to `~/.android/debug.keystore` before `assembleDebug`, which is the path the Android Gradle
plugin signs debug builds with.
